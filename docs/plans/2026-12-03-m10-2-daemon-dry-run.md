---
spec_ref: ../specs/2026-12-03-m10-acceptance-auto-sign-design.md
spec_topic: m10-acceptance-auto-sign
task_count: 3
estimated_phases: [tests, implementation, verification]
dod: "验收员完成/失败后 daemon 组装 facts、调用 core、持久化 review.autoDecision；开关关闭不 approve、不写审计；diff 捕获失败可区分"
status: completed
---

# M10 Plan 2：daemon dry-run 与闸门决策持久化

> **For agentic workers:** 使用 `agent-harness:subagent-driven-development`（推荐）或 `executing-plans` 按 task 执行。

**Goal:** 让每个 review 在验收员结束后都有一份真实的 `autoDecision`，供 UI 显示“为什么需要我”；本 plan 不执行 approve。

**Architecture:** `AutoSignService` 从 DB/workspace policy 组装 `AutoAcceptanceFacts`，调用 core 纯函数，写 `review.auto_decision_json`；supervisor 在验收员收口时触发。diff 捕获失败通过 `captureFailed` 与“空 diff”区分，facts 侧 fail-closed。

**Tech Stack:** Fastify 5 daemon、better-sqlite3/drizzle、vitest、test-only ScriptedAdapter。

**Commit strategy:** 每个 task 末尾一次 commit。

---

### Task 1: diff 捕获失败可区分

Blocking: none
Slice type: tracer-bullet
Seam: `captureDiff` 的 `captureFailed`

**Files:**
- Modify: `packages/protocol/src/api.ts`（`DiffSnapshot`）
- Modify: `apps/daemon/src/verify/diff.ts`
- Test: `apps/daemon/test/verify-diff.test.ts`
- Test: `packages/protocol/test/api.test.ts`

**Interfaces:**
- Produces: `DiffSnapshot.captureFailed: boolean`（默认 false）；非 git / `git status` 失败返回 `captureFailed=true` 的空快照。

- [x] **Step 1: 写失败测试**

`apps/daemon/test/verify-diff.test.ts` 增加：

```ts
it('marks capture failure for non-git and failed status', async () => {
  const plain = mkdtempSync(join(tmpdir(), 'baton-nogit-'))
  dirs.push(plain)
  const snapshot = await captureDiff(plain, () => 1)
  expect(snapshot.captureFailed).toBe(true)
  expect(snapshot.files).toEqual([])
})

it('does not mark a clean git repo as failed', async () => {
  const repo = initRepo()
  const snapshot = await captureDiff(repo, () => 1)
  expect(snapshot.captureFailed).toBe(false)
})
```

`packages/protocol/test/api.test.ts` 增加：

```ts
it('defaults DiffSnapshot.captureFailed to false', () => {
  expect(
    DiffSnapshot.parse({ v: 1, capturedAt: 1, baseRef: 'HEAD', truncated: false, files: [] })
      .captureFailed,
  ).toBe(false)
})
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @evanfang0054/baton exec vitest run test/verify-diff.test.ts` 与 `pnpm --filter @baton/protocol exec vitest run test/api.test.ts`
Expected: FAIL（字段不存在/undefined）。

- [x] **Step 3: 实现**

`packages/protocol/src/api.ts`：

```ts
export const DiffSnapshot = z.object({
  v: z.literal(1),
  capturedAt: Timestamp,
  baseRef: z.literal('HEAD'),
  truncated: z.boolean(),
  /** git 状态读取失败/非 repo 时为 true；与“干净 diff”区分，自动验收必须 fail-closed。 */
  captureFailed: z.boolean().default(false),
  files: z.array(DiffFile),
})
```

`apps/daemon/src/verify/diff.ts`：

```ts
function emptySnapshot(now: () => number, captureFailed = false): DiffSnapshot {
  return {
    v: 1,
    capturedAt: now(),
    baseRef: 'HEAD',
    truncated: false,
    captureFailed,
    files: [],
  }
}

export async function captureDiff(...) {
  if (!(await isGitRepo(workspacePath))) return emptySnapshot(now, true)
  const status = await git([...])
  if (status.exitCode !== 0) return emptySnapshot(now, true)
  // 正常返回时 captureFailed: false
  return { v: 1, ..., captureFailed: false, files }
}
```

- [x] **Step 4: 跑测试**

Run: 同上。
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/protocol/src/api.ts apps/daemon/src/verify/diff.ts apps/daemon/test/verify-diff.test.ts packages/protocol/test/api.test.ts
git commit -m "feat(daemon): 区分 diff 捕获失败与空 diff"
```

---

### Task 2: `AutoSignService` facts 组装与持久化

Blocking: Task 1
Slice type: tracer-bullet
Seam: `createAutoSignService(...).evaluate(taskId, reviewId)`

**Files:**
- Create: `apps/daemon/src/acceptance/auto-sign-service.ts`
- Modify: `apps/daemon/src/db/repositories.ts`（`setReviewAutoDecision` 事务）
- Test: `apps/daemon/test/auto-sign-service.test.ts`

**Interfaces:**
- Consumes: `evaluateAutoAcceptance`、`getAcceptanceResponse`、`getTask`、`getWorkspace`、`getReview`、`listReviewsByTask`、`listTaskStatusHistory`、`listWorkspaceAnnotations`、`listAnnotations`、`getReviewDiff`、`loadPolicy`。
- Produces: `createAutoSignService(deps)` → `{ evaluate(taskId, reviewId): AutoAcceptanceDecision | null }`。

- [x] **Step 1: 写失败测试**

`apps/daemon/test/auto-sign-service.test.ts` 使用 `createTestRuntime()` + `seedTask` + `insertReview` + acceptance fixture：

```ts
function fixture(options: { policyEnabled?: boolean; verifierVerdict?: 'pass' | 'fail' } = {}) {
  const handle = createTestRuntime({ trusted: true })
  const seeded = seedTask(handle.database.raw, { taskStatus: 'review' })
  handle.database.db.transaction((tx) => {
    insertReview(tx, {
      id: 'r1',
      taskId: seeded.taskId,
      verdict: null,
      verifyExitCode: 0,
      verifyOutput: 'ok',
      diffStat: { filesChanged: 1, insertions: 2, deletions: 0 },
      decidedAt: null,
    })
    insertAcceptanceContract(tx, {
      id: 'c1', taskId: seeded.taskId, version: 1, status: 'draft',
      createdBy: 'verifier', revision: 0, truncated: false, createdAt: 1, frozenAt: null,
    })
    insertAcceptanceItems(tx, [
      { id: 'i1', contractId: 'c1', ordinal: 1, text: '登录成功', status: 'pass', evidence: 'src/login.tsx:1', source: 'verifier', updatedAt: 1 },
    ])
    insertAcceptanceRun(tx, {
      id: 'run1', taskId: seeded.taskId, contractId: 'c1', reviewId: 'r1',
      verifierTaskId: null, status: 'complete', verdict: options.verifierVerdict ?? 'pass',
      summary: 'ok', createdAt: 1, completedAt: 2,
    })
  })
  updateReviewDiff(handle.database.db, 'r1', {
    v: 1, capturedAt: 3, baseRef: 'HEAD', truncated: false, captureFailed: false,
    files: [{ path: 'src/login.tsx', oldPath: undefined, status: 'modified', insertions: 2, deletions: 0, patch: '' }],
  })
  return { handle, seeded }
}

it('persists auto approve decision without approving the task', () => {
  const { handle, seeded } = fixture()
  const service = createAutoSignService({ ...handle.runtimeDeps? })
  const decision = service.evaluate(seeded.taskId, 'r1')
  expect(decision?.decision).toBe('auto_approve')
  expect(getReview(handle.database.db, 'r1')?.autoDecision?.decision).toBe('auto_approve')
  expect(getTask(handle.database.db, seeded.taskId)?.status).toBe('review')
})

it('persists human reasons for verifier fail / open annotation / capture failure', () => {
  // each case: expect reasons contain verifier_not_pass / open_annotations / diff_unavailable
})
```

需要给 `createAutoSignService` 传 `db`、`config`、`now`、`killSwitch`、`logger`。测试可直接用 `handle.database.db`、`handle.config`、`handle.now`、`() => false`。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @evanfang0054/baton exec vitest run test/auto-sign-service.test.ts`
Expected: FAIL（模块不存在）。

- [x] **Step 3: 实现**

`auto-sign-service.ts` 关键函数：

```ts
export interface AutoSignService {
  evaluate(taskId: string, reviewId: string): AutoAcceptanceDecision | null
}

export function createAutoSignService(deps: {
  db: Db
  config: Pick<Config, 'workspacesRoot'>
  now: () => number
  killSwitch: () => boolean
  logger?: Logger
}): AutoSignService {
  function evaluate(taskId: string, reviewId: string): AutoAcceptanceDecision | null {
    const task = getTask(deps.db, taskId)
    const review = getReview(deps.db, reviewId)
    if (!task || !review || review.taskId !== taskId) return null
    const workspace = getWorkspace(deps.db, task.workspaceId)
    if (!workspace) return persistUnavailable(reviewId, 'workspace not found')
    const policy = safeLoadPolicy(workspace)
    const acceptance = getAcceptanceResponse(deps.db, task, deps.config)
    const diff = getReviewDiff(deps.db, reviewId)
    const facts = AutoAcceptanceFacts.parse({
      policy: { enabled: policy.autoAcceptance.enabled, autopilotEnabled: policy.autopilot.enabled, policyVersion: hashPolicy(policy) },
      workspaceTrusted: workspace.trusted,
      killSwitch: deps.killSwitch(),
      task: {
        id: task.id,
        status: task.status,
        isVerifierTask: task.origin?.source === 'supervisor-review',
        deliveryId: task.deliveryId ?? null,
        hasWorktree: task.workspaceMode !== 'worktree' || Boolean(task.worktreePath),
        hasPriorHumanDecision: hasPriorHumanDecision(deps.db, taskId),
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
      acceptance: acceptance ? {
        contractId: acceptance.contract.id,
        contractVersion: acceptance.contract.version,
        contractRevision: acceptance.contract.revision,
        ...acceptance.report.acceptance.counts,
        reportHash: acceptance.report.hash ?? null,
      } : null,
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
        files: diff?.files.map((file) => ({ path: file.path, ...(file.oldPath ? { oldPath: file.oldPath } : {}), status: file.status })) ?? [],
      },
    })
    const decision = evaluateAutoAcceptance(facts, deps.now())
    setReviewAutoDecision(deps.db, reviewId, decision)
    return decision
  }

  function persistUnavailable(reviewId: string, message: string): AutoAcceptanceDecision {
    const decision = { decision: 'human', gate: 'prefilter', reasons: ['facts_unavailable'], evaluatedAt: deps.now(), policyVersion: 'unknown', contractId: null, contractVersion: null, contractRevision: null, reportHash: null }
    setReviewAutoDecision(deps.db, reviewId, decision)
    deps.logger?.warn({ event: 'auto_sign.facts_unavailable', reviewId, message }, 'auto sign facts unavailable')
    return decision
  }
}
```

`hasPriorHumanDecision`：

```ts
function hasPriorHumanDecision(db: Db, taskId: string): boolean {
  const priorHumanReview = listReviewsByTask(db, taskId).some(
    (review) => review.verdict !== null && review.decidedBy !== 'auto',
  )
  if (priorHumanReview) return true
  const history = listTaskStatusHistory(db, taskId, 1000).items
  return history.some(
    (item) =>
      (item.status === 'todo' || item.status === 'queued') &&
      (item.previousStatus === 'done' || item.previousStatus === 'cancelled'),
  )
}
```

`countOpenAnnotationsForTask`：

```ts
function countOpenAnnotationsForTask(db: Db, task: Task): number {
  if (task.deliveryId) return 0
  return listWorkspaceAnnotations(db, { workspaceId: task.workspaceId, status: 'open' })
    .filter((annotation) => annotation.taskId === task.id).length
}
function countOpenDeliveryAnnotations(db: Db, task: Task): number {
  if (!task.deliveryId) return 0
  return listAnnotations(db, { deliveryId: task.deliveryId, ...(task.stageKey ? { stageKey: task.stageKey } : {}), status: 'open' }).length
}
```

`safeLoadPolicy`：catch 返回默认 `PolicySchema.parse({})` 并记录 `policy_read_failed`；在 facts 中 policyVersion 用 `'unavailable'`，并让 `evaluateAutoAcceptance` 得到 `enabled=false`? That would reason `auto_acceptance_off`, not `evaluation_error`. Better if policy read fails, persist `evaluation_error` directly and return. The service can `persistUnavailable(reviewId, 'policy read failed', 'evaluation_error')`.

`setReviewAutoDecision` transaction: change repository:

```ts
export function setReviewAutoDecision(db: Db, reviewId: string, decision: AutoAcceptanceDecision): void {
  db.transaction((tx) => {
    tx.update(review).set({ autoDecisionJson: JSON.stringify(decision) }).where(eq(review.id, reviewId)).run()
  })
}
```
`db.transaction` accepts callback; yes.

- [x] **Step 4: 跑测试**

Run: `pnpm --filter @evanfang0054/baton exec vitest run test/auto-sign-service.test.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add apps/daemon/src/acceptance/auto-sign-service.ts apps/daemon/src/db/repositories.ts apps/daemon/test/auto-sign-service.test.ts
git commit -m "feat(daemon): 自动验收 facts 组装与 dry-run 持久化"
```

---

### Task 3: supervisor 收口接线

Blocking: Task 2
Slice type: tracer-bullet
Seam: `supervisor.service` 的 `evaluateAutoAcceptance` 回调

**Files:**
- Modify: `apps/daemon/src/supervisor/service.ts`
- Modify: `apps/daemon/src/runtime/index.ts`
- Test: `apps/daemon/test/supervisor-service.test.ts`

**Interfaces:**
- Consumes: `AutoSignService.evaluate`.
- Produces: supervisor deps 新增可选 `evaluateAutoAcceptance?: (taskId: string, reviewId: string) => void`；runtime 注入真实 service。

- [x] **Step 1: 写失败测试**

在 `supervisor-service.test.ts` 的 verifier PASS/FAIL 测试中，给 service deps 传 spy：

```ts
const evaluate = vi.fn()
const service = createSupervisorService({ ..., evaluateAutoAcceptance: evaluate })
const verifierTaskId = seedVerifierTask(database, seeded, targetOrigin, 'PASS')
service.observeTask({ taskId: verifierTaskId, status: 'review', waitingReason: null })
expect(evaluate).toHaveBeenCalledWith(seeded.taskId, expect.any(String))
```

再加一条 fail 路径断言 `evaluate` 仍被调用、目标任务仍 `review`。若使用真实 service，可断言 `getReviewByTask(...).autoDecision` 已写。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @evanfang0054/baton exec vitest run test/supervisor-service.test.ts`
Expected: FAIL（回调未调用）。

- [x] **Step 3: 实现**

`supervisor/service.ts` deps 增加：

```ts
evaluateAutoAcceptance?: (taskId: string, reviewId: string) => void
```

`failAcceptanceRun` 末尾、`concludeVerifier` 的 `recordAcceptance(...)` 之后调用：

```ts
try {
  deps.evaluateAutoAcceptance?.(targetTaskId, reviewId)
} catch (error) {
  deps.logger?.warn({ event: 'auto_sign.evaluate_failed', taskId: targetTaskId, reviewId }, 'auto sign evaluate failed')
}
```

仅在目标仍 `review` 时调用，避免过期 review。

`runtime/index.ts`：

```ts
const autoSign = createAutoSignService({
  db: deps.db,
  config: deps.config,
  now,
  killSwitch: () => deps.state.isKillSwitchOn(),
  ...(deps.logger ? { logger: deps.logger } : {}),
})
```

传给 supervisor service 的 deps：`evaluateAutoAcceptance: (taskId, reviewId) => autoSign.evaluate(taskId, reviewId)`。

- [x] **Step 4: 跑测试与全量 verify**

Run:

```bash
pnpm --filter @evanfang0054/baton exec vitest run test/supervisor-service.test.ts test/auto-sign-service.test.ts
pnpm verify
```

Expected: PASS / 退出码 0。

- [x] **Step 5: Commit**

```bash
git add apps/daemon/src/supervisor/service.ts apps/daemon/src/runtime/index.ts apps/daemon/test/supervisor-service.test.ts
git commit -m "feat(daemon): 验收员收口时写入自动验收决策"
```

---

## Plan 2 完成条件

- 非 git / git status 失败返回 `captureFailed=true`，facts 侧 `diff_unavailable`。
- 验收员完成/失败后 `review.autoDecision` 持久化；目标任务状态不变。
- 开关关闭时 decision 为 `human` + `auto_acceptance_off`；不写 `review.auto_approve` 审计。
- `pnpm verify` 全绿；code review 无 Critical/Important。

## 执行记录（2026-12-03）

- `a3680ae` diff 捕获失败标记。
- `c525623` AutoSignService facts 组装与 dry-run 持久化。
- `e62ad2e` supervisor 收口接线。
- `d87b605` review 修复：当前 review 绑定、run/review 一致、one-evaluation、reopen todo 判定、main 模式 worktree 语义、策略失败 reason。
- 验证：`pnpm verify` 退出码 0；auto-sign 11 条 + supervisor 26 条 + diff 9 条通过；code review Critical/Important 已闭环。
