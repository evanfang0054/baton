import { evaluateAutoAcceptance } from '@baton/core'
import {
  AutoAcceptanceFacts,
  type AutoAcceptanceDecision,
  type Policy,
  type Task,
} from '@baton/protocol'
import type { Config } from '../config.js'
import { getAcceptanceResponse } from '../acceptance/report-service.js'
import { hashPolicy } from '../automation/version.js'
import { listAnnotations, listWorkspaceAnnotations } from '../db/delivery-repositories.js'
import {
  getReview,
  getReviewDiff,
  getTaskDetail,
  getWorkspace,
  listReviewsByTask,
  listTaskStatusHistory,
  setReviewAutoDecision,
} from '../db/repositories.js'
import type { Db } from '../db/types.js'
import type { Logger } from '../log.js'
import { loadPolicy } from '../workspace/policy.js'
import { resolveWorkspaceDir } from '../workspace/resolver.js'

export interface AutoSignService {
  evaluate(taskId: string, reviewId: string): AutoAcceptanceDecision | null
}

export interface AutoSignServiceDeps {
  db: Db
  config: Pick<Config, 'workspacesRoot'>
  now: () => number
  killSwitch: () => boolean
  logger?: Logger
}

function hasPriorHumanDecision(db: Db, taskId: string): boolean {
  const priorHumanReview = listReviewsByTask(db, taskId).some(
    (review) => review.verdict !== null && review.decidedBy !== 'auto',
  )
  if (priorHumanReview) return true

  // reopen 不写独立审计：用状态历史识别 done/cancelled → queued，避免机器循环代签。
  return listTaskStatusHistory(db, taskId, 1000).items.some(
    (item) =>
      item.status === 'queued' &&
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
    deps.logger?.warn({ event: 'auto_sign.facts_unavailable', reviewId, reason }, message)
    return decision
  }

  function evaluate(taskId: string, reviewId: string): AutoAcceptanceDecision | null {
    const task = getTaskDetail(deps.db, taskId)?.task
    const review = getReview(deps.db, reviewId)
    if (!task || !review || review.taskId !== taskId) return null
    // 人已经决定后不再写一份可能相反的 dry-run 决策，避免 UI 误读。
    if (review.verdict !== null) return null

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
        'evaluation_error',
        error instanceof Error ? error.message : 'policy read failed',
      )
    }

    try {
      const acceptance = getAcceptanceResponse(deps.db, task, deps.config)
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
          hasWorktree: Boolean(task.worktreePath),
          hasPriorHumanDecision: hasPriorHumanDecision(deps.db, task.id),
        },
        review: {
          id: review.id,
          verifyExitCode: review.verifyExitCode,
          decidedBy: review.decidedBy,
          verdict: review.verdict,
        },
        verifier: {
          runStatus: acceptance?.run?.status ?? null,
          verdict: acceptance?.run?.verdict ?? null,
        },
        acceptance: acceptance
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
      return decision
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
