import { evaluateAutoAcceptance } from '@baton/core'
import {
  AutoAcceptanceFacts,
  type AutoAcceptanceDecision,
  type Policy,
  type Task,
  type TaskTransitionEvent,
} from '@baton/protocol'
import type { Config } from '../config.js'
import { getAcceptanceResponse } from '../acceptance/report-service.js'
import { hashPolicy } from '../automation/version.js'
import { listAnnotations, listWorkspaceAnnotations } from '../db/delivery-repositories.js'
import {
  getReview,
  getReviewByTask,
  getReviewDiff,
  getTaskDetail,
  getWorkspace,
  insertAudit,
  listReviewsByTask,
  listTaskStatusHistory,
  setReviewAutoDecision,
} from '../db/repositories.js'
import type { Db } from '../db/types.js'
import type { Logger } from '../log.js'
import type { TransitionOutcome } from '../runtime/types.js'
import { loadPolicy } from '../workspace/policy.js'
import { resolveWorkspaceDir } from '../workspace/resolver.js'

export interface AutoSignService {
  evaluate(taskId: string, reviewId: string): AutoAcceptanceDecision | null
}

export interface AutoSignServiceDeps {
  db: Db
  config: Pick<Config, 'workspacesRoot'>
  now: () => number
  newId: () => string
  killSwitch: () => boolean
  /** 缺省时只做 dry-run，不执行 approve。 */
  applyTransition?: (taskId: string, event: TaskTransitionEvent) => TransitionOutcome
  logger?: Logger
}

function hasPriorHumanDecision(db: Db, taskId: string): boolean {
  const priorHumanReview = listReviewsByTask(db, taskId).some(
    (review) => review.verdict !== null && review.decidedBy !== 'auto',
  )
  if (priorHumanReview) return true

  // reopen 的 transition 落在 todo（不是 queued）；用 previousStatus 识别 done/cancelled → todo/queued。
  return listTaskStatusHistory(db, taskId, 1000).items.some(
    (item) =>
      (item.status === 'todo' || item.status === 'queued') &&
      (item.previousStatus === 'done' || item.previousStatus === 'cancelled'),
  )
}

function countOpenAnnotationsForTask(db: Db, task: Task): number {
  if (task.deliveryId) return 0
  return listWorkspaceAnnotations(db, {
    workspaceId: task.workspaceId,
    status: 'open',
  }).filter((annotation) => annotation.taskId === task.id).length
}

function countOpenDeliveryAnnotations(db: Db, task: Task): number {
  if (!task.deliveryId) return 0
  return listAnnotations(db, {
    deliveryId: task.deliveryId,
    ...(task.stageKey ? { stageKey: task.stageKey } : {}),
    status: 'open',
  }).length
}

export function createAutoSignService(deps: AutoSignServiceDeps): AutoSignService {
  function persistUnavailable(
    reviewId: string,
    reason: 'facts_unavailable' | 'evaluation_error',
    message: string,
  ): AutoAcceptanceDecision {
    const decision: AutoAcceptanceDecision = {
      decision: 'human',
      gate: 'prefilter',
      reasons: [reason],
      evaluatedAt: deps.now(),
      policyVersion: 'unavailable',
      contractId: null,
      contractVersion: null,
      contractRevision: null,
      reportHash: null,
    }
    setReviewAutoDecision(deps.db, reviewId, decision)
    deps.logger?.warn({ event: 'auto_sign.evaluation_failed', reviewId, reason }, message)
    return decision
  }

  function auditSkip(reviewId: string, decision: AutoAcceptanceDecision, code: string): void {
    if (!deps.applyTransition) return
    deps.db.transaction((tx) =>
      insertAudit(tx, {
        id: deps.newId(),
        ts: deps.now(),
        actor: 'daemon',
        action: 'review.auto_sign_skipped',
        detail: {
          reviewId,
          authority: 'auto-acceptance',
          gate: decision.gate,
          reasons: decision.reasons,
          policyVersion: decision.policyVersion,
          reportHash: decision.reportHash,
          code,
        },
      }),
    )
  }

  function executeDecision(
    task: Task,
    reviewId: string,
    decision: AutoAcceptanceDecision,
  ): AutoAcceptanceDecision {
    if (decision.decision !== 'auto_approve' || !deps.applyTransition) {
      return decision
    }
    if (task.status !== 'review') {
      auditSkip(reviewId, decision, 'not_review')
      return decision
    }
    const auditDetail = {
      taskId: task.id,
      reviewId,
      authority: 'auto-acceptance',
      gate: decision.gate,
      reasons: decision.reasons,
      policyVersion: decision.policyVersion,
      contractId: decision.contractId,
      contractVersion: decision.contractVersion,
      contractRevision: decision.contractRevision,
      reportHash: decision.reportHash,
    }
    const outcome = deps.applyTransition(task.id, {
      type: 'approve',
      reviewId,
      decidedBy: 'auto',
      // 成功审计必须与 approve 同事务；失败时 approve 不落库，再单独写 skipped。
      autoSignAudit: {
        action: 'review.auto_approve',
        detail: auditDetail,
        event: { decision: 'auto_approve', gate: decision.gate, reasons: decision.reasons },
      },
    })
    if (!outcome.ok) {
      deps.db.transaction((tx) =>
        insertAudit(tx, {
          id: deps.newId(),
          ts: deps.now(),
          actor: 'daemon',
          action: 'review.auto_sign_skipped',
          detail: { ...auditDetail, code: outcome.error.code },
        }),
      )
    }
    return decision
  }

  function evaluate(taskId: string, reviewId: string): AutoAcceptanceDecision | null {
    const task = getTaskDetail(deps.db, taskId)?.task
    const review = getReview(deps.db, reviewId)
    if (!task || !review || review.taskId !== taskId) return null
    // 只评估当前轮 review；过期 review 的 facts 会混入新合同，必须 fail-closed。
    if (getReviewByTask(deps.db, taskId)?.id !== reviewId) return null
    // 人已经决定后不再写一份可能相反的 dry-run 决策，避免 UI 误读。
    if (review.verdict !== null) {
      if (review.autoDecision?.decision === 'auto_approve') {
        auditSkip(reviewId, review.autoDecision, 'already_decided')
      }
      return null
    }
    // 已有 auto_approve 且允许执行时重新评估，避免开关/kill switch/红线变化后 fail-open。
    if (
      review.autoDecision &&
      !(review.autoDecision.decision === 'auto_approve' && deps.applyTransition)
    ) {
      return review.autoDecision
    }

    const workspace = getWorkspace(deps.db, task.workspaceId)
    if (!workspace) return persistUnavailable(reviewId, 'facts_unavailable', 'workspace not found')

    let policy: Policy
    let policyVersion: string
    try {
      const root = resolveWorkspaceDir(deps.config.workspacesRoot, workspace.relPath)
      policy = loadPolicy(root)
      policyVersion = hashPolicy(policy)
    } catch (error) {
      return persistUnavailable(
        reviewId,
        'facts_unavailable',
        error instanceof Error ? error.message : 'policy read failed',
      )
    }

    try {
      const acceptance = getAcceptanceResponse(deps.db, task, deps.config)
      const runMatches = acceptance?.run?.reviewId === reviewId
      const diff = getReviewDiff(deps.db, reviewId)
      const facts = AutoAcceptanceFacts.parse({
        policy: {
          enabled: policy.autoAcceptance.enabled,
          autopilotEnabled: policy.autopilot.enabled,
          policyVersion,
        },
        workspaceTrusted: workspace.trusted,
        killSwitch: deps.killSwitch(),
        task: {
          id: task.id,
          status: task.status,
          isVerifierTask: task.origin?.source === 'supervisor-review',
          deliveryId: task.deliveryId ?? null,
          // main 模式没有 worktree 是正常路径；只有 worktree 模式缺路径才 fail-closed。
          hasWorktree: task.workspaceMode !== 'worktree' || Boolean(task.worktreePath),
          hasPriorHumanDecision: hasPriorHumanDecision(deps.db, task.id),
        },
        review: {
          id: review.id,
          verifyExitCode: review.verifyExitCode,
          decidedBy: review.decidedBy,
          verdict: review.verdict,
        },
        verifier: {
          runStatus: runMatches ? (acceptance?.run?.status ?? null) : null,
          verdict: runMatches ? (acceptance?.run?.verdict ?? null) : null,
        },
        acceptance:
          acceptance && runMatches
            ? {
                contractId: acceptance.contract.id,
                contractVersion: acceptance.contract.version,
                contractRevision: acceptance.contract.revision,
                ...acceptance.report.acceptance.counts,
                reportHash: acceptance.report.hash ?? null,
              }
            : null,
        artifactsMissing: [],
        annotations: {
          openTaskCount: countOpenAnnotationsForTask(deps.db, task),
          openDeliveryCount: countOpenDeliveryAnnotations(deps.db, task),
        },
        diff: {
          available: Boolean(diff) && diff?.captureFailed !== true,
          filesChanged: review.diffStat.filesChanged,
          insertions: review.diffStat.insertions,
          deletions: review.diffStat.deletions,
          files:
            diff?.files.map((file) => ({
              path: file.path,
              ...(file.oldPath ? { oldPath: file.oldPath } : {}),
              status: file.status,
            })) ?? [],
        },
      })
      const decision = evaluateAutoAcceptance(facts, deps.now())
      setReviewAutoDecision(deps.db, reviewId, decision)
      return executeDecision(task, reviewId, decision)
    } catch (error) {
      return persistUnavailable(
        reviewId,
        'evaluation_error',
        error instanceof Error ? error.message : 'auto sign evaluation failed',
      )
    }
  }

  return { evaluate }
}
