---
spec_ref: ../specs/2026-12-03-m10-acceptance-auto-sign-design.md
spec_topic: m10-acceptance-auto-sign
task_count: 3
estimated_phases: [tests, implementation, verification]
dod: "开关开启且三闸门全过时 daemon 代签 approve；审计 review.auto_approve；digest 有 autoAccepted；任务历史显示自动通过"
status: completed
---

# M10 Plan 4：daemon 代签执行与 digest

> **For agentic workers:** 使用 `agent-harness:subagent-driven-development`（推荐）或 `executing-plans` 按 task 执行。

**Goal:** 在 dry-run 决策之上，只有 `auto_approve` 且开关生效时执行 approve；写审计、进 digest、任务历史可识别。

**Architecture:** `AutoSignService` 新增可选 `applyTransition`；runtime 注入 transition runner。审计在 service 内用 `insertAudit` 写；digest 从 `review.decidedBy='auto'` 派生。

**Commit strategy:** 每个 task 末尾一次 commit。

---

### Task 1: AutoSignService 执行代签

Blocking: none
Slice type: tracer-bullet
Seam: `evaluate` 返回后 `applyTransition` 被调用

**Files:**
- Modify: `apps/daemon/src/acceptance/auto-sign-service.ts`
- Test: `apps/daemon/test/auto-sign-service.test.ts`

**Interfaces:**
- `AutoSignServiceDeps` 增加 `applyTransition?`、`newId`；`applyTransition` 类型 `(taskId, TaskTransitionEvent) => TransitionOutcome`。

- [x] **Step 1: 写失败测试**

```ts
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
      return { ok: true, taskId, status: 'done', previousStatus: 'review', retryCount: 0, waitingReason: null, events: [] }
    },
  })
  const decision = service.evaluate(handle.seeded.taskId, 'r1')
  expect(decision?.decision).toBe('auto_approve')
  expect(calls).toEqual([{ taskId: handle.seeded.taskId, event: { type: 'approve', reviewId: 'r1', decidedBy: 'auto' } }])
  const audit = handle.database.raw.prepare("select action from audit where action = 'review.auto_approve'").get()
  expect(audit).toBeTruthy()
})

it('does not approve in dry-run or when decision is human', () => {
  // no applyTransition → no call/audit；verifier fail + applyTransition → no call
})
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @evanfang0054/baton exec vitest run test/auto-sign-service.test.ts`
Expected: FAIL。

- [x] **Step 3: 实现**

- deps 增加 `newId`、`applyTransition?`。
- 把现有 `if (review.autoDecision) return review.autoDecision` 改为可继续执行：
```ts
let decision = review.autoDecision
if (!decision) { /* 现有 facts/evaluate/persist */ }
if (decision.decision === 'auto_approve' && deps.applyTransition && task.status === 'review') {
  const outcome = deps.applyTransition(task.id, { type: 'approve', reviewId, decidedBy: 'auto' })
  deps.db.transaction((tx) => insertAudit(tx, {
    id: deps.newId(), ts: deps.now(), actor: 'daemon',
    action: outcome.ok ? 'review.auto_approve' : 'review.auto_sign_skipped',
    detail: { taskId: task.id, reviewId, gate: decision.gate, reasons: decision.reasons, policyVersion: decision.policyVersion, contractId: decision.contractId, contractVersion: decision.contractVersion, contractRevision: decision.contractRevision, reportHash: decision.reportHash, ...(outcome.ok ? {} : { code: outcome.error.code }) },
  }))
}
return decision
```

- [x] **Step 4: 跑测试**

Run: `pnpm --filter @evanfang0054/baton exec vitest run test/auto-sign-service.test.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add apps/daemon/src/acceptance/auto-sign-service.ts apps/daemon/test/auto-sign-service.test.ts
git commit -m "feat(daemon): 自动验收通过时执行代签"
```

---

### Task 2: runtime 注入与 digest 记录

Blocking: Task 1
Slice type: tracer-bullet
Seam: 真实 runtime 代签 + digest `autoAccepted`

**Files:**
- Modify: `apps/daemon/src/runtime/index.ts`
- Modify: `apps/daemon/src/automation/digest.ts`
- Test: `apps/daemon/test/automation-digest.test.ts`

**Interfaces:**
- `createAutoSignService` 传入 `applyTransition`（transition runner）与 `newId`。
- `DigestReport.autoAccepted` 由 review 派生；`changes.autoAccepted` 计数。

- [x] **Step 1: 写失败测试**

在 `automation-digest.test.ts` 增加：task review `decidedBy='auto'`、`decidedAt` 在窗口内 → `report.autoAccepted[0]` 含 taskId/reviewId，`changes.autoAccepted=1`；窗口外不计数。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @evanfang0054/baton exec vitest run test/automation-digest.test.ts`
Expected: FAIL。

- [x] **Step 3: 实现**

- runtime 创建 `autoSign` 时加：
```ts
newId,
applyTransition: (taskId, event) =>
  transitionRunnerHolder.value
    ? transitionRunnerHolder.value.applyTransition(taskId, event)
    : { ok: false, error: appError('runtime_not_ready', 'transition runner is not ready') },
```
- digest 循环 tasks 时收集 `review.decidedBy==='auto' && decidedAt >= windowStart` 的 refs；report 覆盖 `autoAccepted` 与 `changes.autoAccepted`。
- reasonSummary 用 `review.autoDecision?.reasons.join('、')`，截 200。

- [x] **Step 4: 跑测试与 verify**

Run:

```bash
pnpm --filter @evanfang0054/baton exec vitest run test/automation-digest.test.ts test/auto-sign-service.test.ts
pnpm verify
```

Expected: PASS / 退出码 0。

- [x] **Step 5: Commit**

```bash
git add apps/daemon/src/runtime/index.ts apps/daemon/src/automation/digest.ts apps/daemon/test/automation-digest.test.ts
git commit -m "feat(daemon): 代签执行接线与 digest 记录"
```

---

### Task 3: 任务历史显示自动通过

Blocking: Task 2
Slice type: verification
Seam: `TaskHistory` review 条目

**Files:**
- Modify: `apps/web/src/features/tasks/TaskHistory.tsx`
- Test: `apps/web/src/features/tasks/TaskHistory.test.tsx`

- [x] **Step 1: 写失败测试**

review fixture `decidedBy:'auto'`、`verdict:'approved'`；断言出现“自动通过”。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @baton/web exec vitest run src/features/tasks/TaskHistory.test.tsx`
Expected: FAIL。

- [x] **Step 3: 实现**

`TaskHistory` review 分支：
```tsx
{item.review.decidedBy === 'auto' ? '自动通过' : item.review.verdict === 'approved' ? '通过' : ...}
```

- [x] **Step 4: 跑测试与 verify**

Run: `pnpm --filter @baton/web exec vitest run src/features/tasks/TaskHistory.test.tsx && pnpm verify`
Expected: PASS / 退出码 0。

- [x] **Step 5: Commit**

```bash
git add apps/web/src/features/tasks/TaskHistory.tsx apps/web/src/features/tasks/TaskHistory.test.tsx
git commit -m "feat(web): 任务历史标识自动通过"
```

---

### Task 4: WS 事件与看板徽标

Blocking: Task 1
Slice type: verification
Seam: approve 事务内推 `review.auto_decided`；`/api/tasks` 带 `autoAccepted`

**Files:**
- Modify: `packages/protocol/src/events.ts`
- Modify: `packages/protocol/src/transitions.ts`
- Modify: `packages/protocol/src/api.ts`
- Modify: `packages/core/src/state-machine/{types,effects,transition}.ts`
- Modify: `apps/daemon/src/runtime/effects.ts`
- Modify: `apps/daemon/src/http/tasks.ts`
- Modify: `apps/web/src/features/realtime/RealtimeProvider.tsx`
- Modify: `apps/web/src/features/tasks/TaskCard.tsx`
- Test: `apps/daemon/test/auto-sign-service.test.ts`、`apps/daemon/test/rest-api.test.ts`、`apps/web/src/features/realtime/RealtimeProvider.test.tsx`、`apps/web/src/features/tasks/TaskCard.test.tsx`

- [x] **Step 1: 写失败测试**

真实 transition 断言 `ws_event` 有 `review.auto_decided`；`/api/tasks` 自动通过任务带 `autoAccepted: true`；Realtime 收到事件刷新 task/tasks；TaskCard 显示「自动通过」。

- [x] **Step 2: 跑测试确认失败**

- [x] **Step 3: 实现**

`auditAutoSign` effect 携带 `event { decision, gate, reasons }`，daemon 在同一事务 `appendWs`；TaskSummary 增加可选 `autoAccepted`；看板卡片与实时刷新消费。

- [x] **Step 4: 跑测试与 verify**

- [x] **Step 5: Commit**

---

## Plan 4 完成条件

- 开关开启 + 三闸门全过才 approve；human 决策不 approve。
- 每次执行写 `review.auto_approve` / `review.auto_sign_skipped` 审计；成功审计与 approve 同事务。
- 持久化的 `auto_approve` 在执行前重新评估，开关/红线变化后不 fail-open。
- approve 同事务推 `review.auto_decided`；看板 Done 卡显示「自动通过」。
- digest `autoAccepted` 与计数正确；窗口外、交付任务不计。
- 任务历史显示“自动通过”。
- `pnpm verify` 全绿。

## 执行记录（2026-12-03）

- `b52e3cf` daemon 代签执行与 digest 记录。
- 评审修复：成功审计改为 approve transition effect（同事务）；持久化 `auto_approve` 执行前重新评估；digest 只统计 `autoDecision=auto_approve` 且非交付，列表最多 20、总数单列；补 `already_decided` / `not_review` skip 审计；总管在目标任务已 done 时提示自动通过而非继续等待。
- 补齐 spec 5.6：approve 事务内写 `review.auto_decided` WS 事件（断线可重放）；`/api/tasks` 增加 `autoAccepted`，TaskCard 显示「自动通过」；RealtimeProvider 收到事件刷新并提示可 reopen。
- 测试：`auto-sign-service` 16 条（含真实 runtime 事务与重评估）、`automation-digest` 9 条（含窗口外、交付排除）、`supervisor-service` 27 条（含自动通过通知）、`rest-api` 14 条、web Realtime/TaskCard/TaskHistory 24 条。
- 验证：`pnpm verify` 退出码 0。
