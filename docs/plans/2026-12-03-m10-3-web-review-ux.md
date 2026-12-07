---
spec_ref: ../specs/2026-12-03-m10-acceptance-auto-sign-design.md
spec_topic: m10-acceptance-auto-sign
task_count: 2
estimated_phases: [tests, implementation, verification]
dod: "ReviewCard 一屏结论、证据收起、override 预填、AC 编辑折叠；桌面/移动端可用；不新增页面"
status: completed
---

# M10 Plan 3：Web 人审减负

> **For agentic workers:** 使用 `agent-harness:subagent-driven-development`（推荐）或 `executing-plans` 按 task 执行。

**Goal:** 把 ReviewCard 从“证据堆”改成“为什么需要我 + 一屏结论 + 一键通过”，AC 编辑降级为可选展开。

**Architecture:** 只改 web；消费 Plan 2 已持久化的 `review.autoDecision`，不新增路由/页面。证据默认折叠，override 理由由 reasons 预填。

**Tech Stack:** React 19、HeroUI v3、Testing Library、Vitest、Playwright。

**Commit strategy:** 每个 task 末尾一次 commit。

---

### Task 1: ReviewCard 一屏与预填

Blocking: none
Slice type: tracer-bullet
Seam: `ReviewCard` 渲染 `autoDecision`

**Files:**
- Modify: `apps/web/src/features/tasks/ReviewCard.tsx`
- Modify: `apps/web/src/features/tasks/TaskDetailPanel.tsx`
- Test: `apps/web/src/features/tasks/ReviewCard.test.tsx`

**Interfaces:**
- Consumes: `Review.autoDecision`（`AutoAcceptanceDecision | null`）。
- Produces: `ReviewCard` 新增可选 `autoDecision` prop；`whyMeText(decision)` helper。

- [x] **Step 1: 写失败测试**

```tsx
it('shows why me and pre-fills override reason', () => {
  render(
    <CommandProvider send={vi.fn()}>
      <ReviewCard
        review={{ ...review, verifyExitCode: 1 }}
        acceptance={{ counts: { total: 1, pass: 0, fail: 1, pending: 0, waived: 0 }, topFailures: [] }}
        autoDecision={{
          decision: 'human',
          gate: 'redline',
          reasons: ['verify_not_passed'],
          evaluatedAt: 1,
          policyVersion: 'v1',
          contractId: 'c1',
          contractVersion: 1,
          contractRevision: 0,
          reportHash: 'h',
        }}
        onDone={vi.fn()}
      />
    </CommandProvider>,
  )
  expect(screen.getByText(/为什么需要我/)).toBeInTheDocument()
  expect(screen.getByText(/校验未通过/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '通过' }))
  expect(screen.getByLabelText('通过理由')).toHaveValue(expect.stringContaining('校验未通过'))
})

it('hides verify/diff details until 查看证据', () => {
  // verifyOutput 不直接在默认视图出现；点击“查看证据”后才出现
})
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @baton/web exec vitest run src/features/tasks/ReviewCard.test.tsx`
Expected: FAIL。

- [x] **Step 3: 实现**

- `ReviewCard` props 增加 `autoDecision?: AutoAcceptanceDecision | null`。
- 新增 `whyMeText(decision)`：
  - `auto_acceptance_off` → “自动验收未开启”；
  - `verify_not_passed` / `verification_skipped` → “校验未通过/未执行”；
  - `acceptance_not_all_pass` → “验收项未过/待验”；
  - `verifier_not_pass` / `verifier_incomplete` → “验收员未通过/未完成”；
  - `sensitive_path` / `diff_too_large` / `open_annotations` → “命中红线：敏感路径/改动过大/未处理标注”；
  - 其他 → 首条 code 的中文映射。
- 头部加 `为什么需要我：{whyMeText}`；`autoDecision` 缺失时显示“验收员初步验收进行中/未完成”。
- 摘要行只保留 verify、AC、diff、等待时长；`verifyOutput`、`DiffViewer` 入口、AC 明细放进 `<details>` “查看证据”。
- `needsOverride` 时，点击「通过」打开确认区；`overrideReason` 初始值由 reasons 预填（可编辑）。`useState` 初始值根据 `autoDecision` 计算；用户清空后仍要求填写。
- `TaskDetailPanel` 把 `detail.review.autoDecision` 传给 `ReviewCard`。
- AC 编辑：`TaskDetailPanel` 把 `AcceptanceEditor` 包进 `<details><summary>修改验收项</summary>…</details>`；默认关闭。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter @baton/web exec vitest run src/features/tasks/ReviewCard.test.tsx`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add apps/web/src/features/tasks/ReviewCard.tsx apps/web/src/features/tasks/TaskDetailPanel.tsx apps/web/src/features/tasks/ReviewCard.test.tsx
git commit -m "feat(web): 验收卡一屏结论与理由预填"
```

---

### Task 2: 详情与移动端回归

Blocking: Task 1
Slice type: verification
Seam: `TaskDetailPanel` 桌面/移动端渲染

**Files:**
- Modify: `apps/web/src/features/tasks/TaskDetailPanel.tsx`
- Test: `apps/web/src/features/tasks/TaskDetailPanel.test.tsx`
- Test: `apps/web/src/features/tasks/TaskDetailPanel.mobile.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 ReviewCard。
- Produces: 桌面显示折叠 AC 编辑；移动端不显示 AC 编辑。

- [x] **Step 1: 写失败测试**

```tsx
it('collapses acceptance editor behind 修改验收项', async () => {
  // review 状态 + acceptance；断言默认看不到“保存验收清单”，点击“修改验收项”后出现
})
it('does not render acceptance editor on mobile', () => {
  // mobile render 后 queryByText('修改验收项') 为 null
})
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @baton/web exec vitest run src/features/tasks/TaskDetailPanel.test.tsx src/features/tasks/TaskDetailPanel.mobile.test.tsx`
Expected: FAIL。

- [x] **Step 3: 实现**

- 桌面 `TaskDetailPanel` 中 `<details>` 包裹 `AcceptanceEditor`，`summary` 文案“修改验收项（仅验收期间可编辑）”。
- 移动端保持不渲染 `AcceptanceEditor`。
- `ReviewCard` 在移动端仍渲染一屏摘要与折叠证据。

- [x] **Step 4: 跑测试与 verify**

Run:

```bash
pnpm --filter @baton/web exec vitest run src/features/tasks/ReviewCard.test.tsx src/features/tasks/TaskDetailPanel.test.tsx src/features/tasks/TaskDetailPanel.mobile.test.tsx
pnpm verify
```

Expected: PASS / 退出码 0。

- [x] **Step 5: Commit**

```bash
git add apps/web/src/features/tasks/TaskDetailPanel.tsx apps/web/src/features/tasks/TaskDetailPanel.test.tsx apps/web/src/features/tasks/TaskDetailPanel.mobile.test.tsx
git commit -m "feat(web): 验收详情折叠 AC 编辑并适配移动端"
```

---

## Plan 3 完成条件

- ReviewCard 默认只显示“为什么需要我 + 摘要”；证据点击后展开。
- 无红线时 1 click 通过；红线时确认区理由已预填且可编辑。
- AC 编辑默认折叠；移动端不提供 AC 编辑。
- `pnpm verify` 全绿；ReviewCard/TaskDetailPanel 测试通过。

## 执行记录（2026-12-03）

- `7b183f3` ReviewCard 一屏 + 证据折叠 + 理由预填；TaskDetailPanel AC 编辑折叠；移动端不显示编辑。
- 验证：`pnpm verify` 退出码 0；ReviewCard 10 条、TaskDetailPanel 15 条、移动端 1 条、AcceptanceEditor 2 条通过。
