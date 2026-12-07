import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TaskTransitionEvent } from '@baton/protocol'
import { afterEach, describe, expect, it } from 'vitest'
import {
  insertAcceptanceContract,
  insertAcceptanceItems,
  insertAcceptanceRun,
} from '../src/db/acceptance-repository.js'
import { insertAnnotation } from '../src/db/delivery-repositories.js'
import {
  getReview,
  getTask,
  insertReview,
  updateReviewDiff,
  updateReviewVerdict,
} from '../src/db/repositories.js'
import { createAutoSignService } from '../src/acceptance/auto-sign-service.js'
import { createTestRuntime } from './helpers/runtime.js'
import type { TestRuntimeHandle } from './helpers/runtime.js'

const handles: TestRuntimeHandle[] = []

afterEach(async () => {
  await Promise.all(handles.splice(0).map((handle) => handle.cleanup()))
})

function fixture(
  options: {
    enabled?: boolean
    autopilot?: boolean
    verifier?: 'pass' | 'fail'
    captureFailed?: boolean
    invalidPolicy?: boolean
    priorHuman?: boolean
  } = {},
) {
  const handle = createTestRuntime({ trusted: true })
  handles.push(handle)
  const workspace = join(handle.root, handle.seeded.relPath)
  mkdirSync(join(workspace, '.baton'), { recursive: true })
  mkdirSync(join(workspace, 'src'), { recursive: true })
  writeFileSync(join(workspace, 'src/login.tsx'), 'export const login = true\n')
  writeFileSync(
    join(workspace, '.baton/policy.json'),
    options.invalidPolicy
      ? '{not-json'
      : JSON.stringify({
          autopilot: { enabled: options.autopilot ?? true },
          autoAcceptance: { enabled: options.enabled ?? true },
        }),
  )
  handle.database.raw
    .prepare('update task set status = ?, worktree_path = ? where id = ?')
    .run('review', workspace, handle.seeded.taskId)
  handle.database.db.transaction((tx) => {
    if (options.priorHuman) {
      insertReview(tx, {
        id: 'r0',
        taskId: handle.seeded.taskId,
        verdict: null,
        verifyExitCode: 0,
        verifyOutput: 'old',
        diffStat: { filesChanged: 0, insertions: 0, deletions: 0 },
        decidedAt: null,
      })
      updateReviewVerdict(tx, 'r0', 'rejected', 1, 'human')
    }
    insertReview(tx, {
      id: 'r1',
      taskId: handle.seeded.taskId,
      verdict: null,
      verifyExitCode: 0,
      verifyOutput: 'ok',
      diffStat: { filesChanged: 1, insertions: 2, deletions: 0 },
      decidedAt: null,
    })
    insertAcceptanceContract(tx, {
      id: 'c1',
      taskId: handle.seeded.taskId,
      version: 1,
      status: 'draft',
      createdBy: 'verifier',
      revision: 0,
      truncated: false,
      createdAt: 1,
      frozenAt: null,
    })
    insertAcceptanceItems(tx, [
      {
        id: 'i1',
        contractId: 'c1',
        ordinal: 1,
        text: '登录成功',
        status: 'pass',
        evidence: 'src/login.tsx:1',
        source: 'verifier',
        updatedAt: 1,
      },
    ])
    insertAcceptanceRun(tx, {
      id: 'run1',
      taskId: handle.seeded.taskId,
      contractId: 'c1',
      reviewId: 'r1',
      verifierTaskId: null,
      status: 'complete',
      verdict: options.verifier ?? 'pass',
      summary: 'ok',
      createdAt: 1,
      completedAt: 2,
    })
  })
  updateReviewDiff(handle.database.db, 'r1', {
    v: 1,
    capturedAt: 3,
    baseRef: 'HEAD',
    truncated: false,
    captureFailed: options.captureFailed ?? false,
    files: options.captureFailed
      ? []
      : [
          {
            path: 'src/login.tsx',
            status: 'modified',
            insertions: 2,
            deletions: 0,
            patch: '',
          },
        ],
  })
  return { handle, workspace }
}

function serviceFor(handle: TestRuntimeHandle) {
  return createAutoSignService({
    db: handle.database.db,
    config: handle.config,
    now: handle.now,
    newId: handle.newId,
    killSwitch: () => false,
  })
}

describe('auto sign service dry-run', () => {
  it('persists auto approve decision without approving the task', () => {
    const { handle } = fixture()
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.decision).toBe('auto_approve')
    expect(getReview(handle.database.db, 'r1')?.autoDecision?.decision).toBe('auto_approve')
    expect(getTask(handle.database.db, handle.seeded.taskId)?.status).toBe('review')
  })

  it('records verifier fail as human', () => {
    const { handle } = fixture({ verifier: 'fail' })
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.decision).toBe('human')
    expect(decision?.reasons).toContain('verifier_not_pass')
  })

  it('records a failed diff capture as diff unavailable', () => {
    const { handle } = fixture({ captureFailed: true })
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.reasons).toContain('diff_unavailable')
  })

  it('records feature off as human', () => {
    const { handle } = fixture({ enabled: false })
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.reasons).toContain('auto_acceptance_off')
  })

  it('blocks when the task has an open annotation', () => {
    const { handle } = fixture()
    handle.database.db.transaction((tx) =>
      insertAnnotation(tx, {
        id: 'a1',
        workspaceId: handle.seeded.workspaceId,
        deliveryId: null,
        stageKey: null,
        targetNodeIds: [],
        targetArtifactId: null,
        note: '这里要改',
        strokesJson: '[]',
        bbox: { x: 0, y: 0, w: 10, h: 10 },
        imagePath: '.baton/annotations/w1/a1.png',
        status: 'open',
        taskId: handle.seeded.taskId,
        createdAt: 1,
        updatedAt: 1,
        resolvedAt: null,
      }),
    )
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.reasons).toContain('open_annotations')
  })

  it('blocks when the task has a prior human decision', () => {
    const { handle } = fixture({ priorHuman: true })
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.reasons).toContain('prior_human_decision')
  })

  it('persists evaluation error when policy cannot be read', () => {
    const { handle } = fixture({ invalidPolicy: true })
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.decision).toBe('human')
    expect(decision?.reasons).toContain('facts_unavailable')
    expect(getReview(handle.database.db, 'r1')?.autoDecision?.reasons).toContain(
      'facts_unavailable',
    )
  })

  it('allows a main-mode task without a worktree', () => {
    const { handle } = fixture()
    handle.database.raw
      .prepare('update task set workspace_mode = ?, worktree_path = null where id = ?')
      .run('main', handle.seeded.taskId)
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.decision).toBe('auto_approve')
  })

  it('does not evaluate a stale review', () => {
    const { handle } = fixture()
    handle.database.db.transaction((tx) => {
      insertReview(tx, {
        id: 'r0',
        taskId: handle.seeded.taskId,
        verdict: null,
        verifyExitCode: 0,
        verifyOutput: 'old',
        diffStat: { filesChanged: 0, insertions: 0, deletions: 0 },
        decidedAt: null,
      })
      insertReview(tx, {
        id: 'r2',
        taskId: handle.seeded.taskId,
        verdict: null,
        verifyExitCode: 0,
        verifyOutput: 'newest',
        diffStat: { filesChanged: 0, insertions: 0, deletions: 0 },
        decidedAt: null,
      })
    })
    expect(serviceFor(handle).evaluate(handle.seeded.taskId, 'r0')).toBeNull()
    expect(getReview(handle.database.db, 'r0')?.autoDecision).toBeNull()
  })

  it('evaluates a review only once', () => {
    const { handle } = fixture()
    const service = serviceFor(handle)
    const first = service.evaluate(handle.seeded.taskId, 'r1')
    const second = service.evaluate(handle.seeded.taskId, 'r1')
    expect(second).toEqual(first)
    expect(getReview(handle.database.db, 'r1')?.autoDecision?.evaluatedAt).toBe(first?.evaluatedAt)
  })

  it('blocks after a reopen recorded in status history', () => {
    const { handle } = fixture()
    handle.database.raw
      .prepare(
        `insert into ws_event (id, type, payload_json, ts, task_id)
         values (?, 'task.status', ?, 1, ?)`,
      )
      .run(
        'evt-reopen',
        JSON.stringify({
          taskId: handle.seeded.taskId,
          status: 'todo',
          previousStatus: 'done',
          retryCount: 0,
          updatedAt: 1,
        }),
        handle.seeded.taskId,
      )
    const decision = serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.reasons).toContain('prior_human_decision')
  })

  it('approves when auto_approve and applyTransition is available', () => {
    const { handle } = fixture()
    const calls: Array<{ taskId: string; event: TaskTransitionEvent }> = []
    const service = createAutoSignService({
      db: handle.database.db,
      config: handle.config,
      now: handle.now,
      newId: handle.newId,
      killSwitch: () => false,
      applyTransition: (taskId, event) => {
        calls.push({ taskId, event })
        return {
          ok: true,
          taskId,
          status: 'done',
          previousStatus: 'review',
          retryCount: 0,
          waitingReason: null,
          events: [],
        }
      },
    })
    const decision = service.evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.decision).toBe('auto_approve')
    expect(calls).toEqual([
      {
        taskId: handle.seeded.taskId,
        event: {
          type: 'approve',
          reviewId: 'r1',
          decidedBy: 'auto',
          autoSignAudit: {
            action: 'review.auto_approve',
            detail: expect.objectContaining({
              taskId: handle.seeded.taskId,
              reviewId: 'r1',
              authority: 'auto-acceptance',
            }),
            event: { decision: 'auto_approve', gate: null, reasons: [] },
          },
        },
      },
    ])
  })

  it('does not approve a human decision even with applyTransition', () => {
    const { handle } = fixture({ verifier: 'fail' })
    const calls: string[] = []
    const service = createAutoSignService({
      db: handle.database.db,
      config: handle.config,
      now: handle.now,
      newId: handle.newId,
      killSwitch: () => false,
      applyTransition: (taskId) => {
        calls.push(taskId)
        return {
          ok: true,
          taskId,
          status: 'done',
          previousStatus: 'review',
          retryCount: 0,
          waitingReason: null,
          events: [],
        }
      },
    })
    service.evaluate(handle.seeded.taskId, 'r1')
    expect(calls).toEqual([])
  })

  it('does not approve in dry-run without applyTransition', () => {
    const { handle } = fixture()
    serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    expect(
      handle.database.raw
        .prepare("select action from audit where action = 'review.auto_approve'")
        .get(),
    ).toBeUndefined()
  })

  it('runs the real transition and writes the audit atomically', () => {
    const { handle } = fixture()
    const service = createAutoSignService({
      db: handle.database.db,
      config: handle.config,
      now: handle.now,
      newId: handle.newId,
      killSwitch: () => false,
      applyTransition: handle.runtime.applyTransition,
    })
    const decision = service.evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.decision).toBe('auto_approve')
    expect(getTask(handle.database.db, handle.seeded.taskId)?.status).toBe('done')
    expect(getReview(handle.database.db, 'r1')?.decidedBy).toBe('auto')
    const audit = handle.database.raw
      .prepare("select detail_json from audit where action = 'review.auto_approve'")
      .get() as { detail_json: string } | undefined
    expect(JSON.parse(audit?.detail_json ?? '{}')).toMatchObject({
      taskId: handle.seeded.taskId,
      reviewId: 'r1',
      authority: 'auto-acceptance',
    })
    const wsRow = handle.database.raw
      .prepare("select payload_json from ws_event where type = 'review.auto_decided'")
      .get() as { payload_json: string } | undefined
    expect(JSON.parse(wsRow?.payload_json ?? '{}')).toMatchObject({
      taskId: handle.seeded.taskId,
      reviewId: 'r1',
      decision: 'auto_approve',
      gate: null,
      reasons: [],
      decidedBy: 'auto',
    })
  })

  it('revalidates a persisted auto_approve before executing', () => {
    const { handle } = fixture()
    serviceFor(handle).evaluate(handle.seeded.taskId, 'r1')
    writeFileSync(
      join(handle.root, handle.seeded.relPath, '.baton/policy.json'),
      JSON.stringify({ autopilot: { enabled: true }, autoAcceptance: { enabled: false } }),
    )
    const calls: string[] = []
    const service = createAutoSignService({
      db: handle.database.db,
      config: handle.config,
      now: handle.now,
      newId: handle.newId,
      killSwitch: () => false,
      applyTransition: (taskId, event) => {
        calls.push(`${taskId}:${event.type}`)
        return {
          ok: true,
          taskId,
          status: 'done',
          previousStatus: 'review',
          retryCount: 0,
          waitingReason: null,
          events: [],
        }
      },
    })
    const decision = service.evaluate(handle.seeded.taskId, 'r1')
    expect(decision?.reasons).toContain('auto_acceptance_off')
    expect(calls).toEqual([])
  })
})
