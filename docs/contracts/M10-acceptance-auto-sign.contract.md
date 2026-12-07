# Sprint Contract: M10 验收减负与自动代签 v0

## User-visible Outcome

任务结束后，我不再需要进入详情逐条看证据、改 AC、从空白写通过理由。低风险任务在开启自动验收后直接通过，并在任务历史与日报里留下可撤回的记录；需要我决定的任务只显示一屏结论和“为什么需要我”，我点一次就能通过，只有命中红线时才需要我确认理由。

## Definition of Done

- [x] 默认关闭零行为变化：`policy.autoAcceptance.enabled=false`（默认）时，review 完成后任务仍停在 `review`，不产生 `review.auto_approve` 审计，不执行 approve；现有验收相关测试全部通过。
- [x] 生效条件严格：只有 `workspace.trusted=true`、`policy.autopilot.enabled=true`、`policy.autoAcceptance.enabled=true`、`killSwitch=false` 同时成立才可能代签；缺任一条件时 `evaluateAutoAcceptance` 返回 `human` 且 reasons 含对应 code（`workspace_untrusted` / `autopilot_off` / `auto_acceptance_off` / `kill_switch`）。
- [x] 低风险全过代签：fixture 满足 verify exit 0、AC 1-8 条且全部 pass、验收员 verdict=pass、无红线时，代签执行 approve；任务变 `done`，`review.decidedBy='auto'`，审计 `review.auto_approve` 含 gate、reasons、policyVersion、contractId/version/revision、reportHash。
- [x] 红线逐项强制人审：以下每一项单独命中时任务保持 `review`，`decision='human'`，reasons 含对应 code：verify 非 0、`VERIFY_SKIPPED`、AC 缺失、AC fail、AC pending、验收员 fail/incomplete、artifact missing、open annotation、diff 不可用、文件数 >20、±行数 >800、auth/payment/security/config/.github/migrations/依赖清单/CI 路径、delivery 任务、verifier 任务、历史人审或 reopen、worktree 缺失、policy 读取失败。
- [x] 阈值边界可二分：20 文件且 800 行 → 允许；21 文件或 801 行 → 人审；路径匹配大小写、相对路径、越界路径的行为与 spec §5.2 一致。
- [x] dry-run 可验证：开关关闭时仍持久化 `review.autoDecision` 且 UI 可读；不写 `review.auto_approve` 审计、不改变任务状态；旧 review（`auto_decision_json=NULL`）按未评估处理，ReviewCard 回退正常。
- [x] 人审一屏可验证：有红线时 ReviewCard 显示“为什么需要我”原因句；证据默认收起；无红线时点击一次「通过」即发送一次 `review.decide`；有红线时确认区理由已预填且可编辑，确认按钮可用；AC 编辑默认折叠；移动端不提供 AC 编辑且证据可展开。
- [x] 自动记录与撤回：代签后任务历史出现“自动验收通过”及原因摘要；digest 的 `autoAccepted` 含该任务与计数；点撤回调用 `task.reopen`，任务回 `queued`，下一轮 review 因 `prior_human_decision` 强制人审。
- [x] 交付与总管边界：交付任务不触发新代签（manual gate 人审；gate=auto 仍由现有 delivery auto-gate 处理）；`origin='supervisor-review'` 任务不代签；supervisor 工具列表与 prompt 快照不含 approve/reject，工具数不变。
- [x] 数据与兼容：migration 0018 在 fixture DB 升级成功，`review.decided_by`、`review.auto_decision_json` 可空；旧 `decided_by=NULL` 按人审处理；旧 digest 缺 `autoAccepted` 按空数组解析；drop 两列回滚不破坏现有 review。
- [x] 工程门禁：`pnpm verify`、`pnpm verify:full`、`pnpm pack:check`、`pnpm check:boundaries`、`pnpm check:protocol`、`pnpm format:check` 全部退出码 0；新增 core 模块覆盖率 ≥80%；无新增依赖。
- [ ] 证据完整：Playwright 覆盖低风险代签、红线人审、开关关闭、reopen 四条；ego-lite + 真实 Claude 覆盖一条低风险代签与一条敏感路径人审；证据落 `docs/evidence/2026-12-03-m10-auto-acceptance/` 并按脱敏规则处理。（真实链路因推理网关 503 阻塞，见 `docs/evidence/2026-12-03-m10-auto-acceptance/README.md`）

## Boundary Conditions

- Must support：工作区级 autoAcceptance 开关；现有 delivery auto-gate；人工 `review.decide`/`task.reopen`；旧 DB 行；test-only ScriptedAdapter 与真实 Claude。
- Must not break：任务状态机与 `task.status` 单写者；总管无 approve/reject 工具；M8 工作区授权；现有 ReviewCard 打回/附带上下文；移动端验收；现有 Playwright 回归。
- Performance：每次 review 只做一次纯函数评估，不新增模型调用或网络请求；证据折叠时不挂载 DiffViewer 重组件。
- Security：默认关闭；fail-closed；审计与 kill switch 必须生效；原因与证据只使用相对路径，不写绝对路径、token、env、transcript。

## Acceptance Criteria

- Computational：
  - `pnpm verify`、`pnpm verify:full`、`pnpm pack:check`、`pnpm check:boundaries`、`pnpm check:protocol`、`pnpm format:check` 退出码 0。
  - 定向测试：core `evaluateAutoAcceptance` 矩阵与快照；daemon dry-run/执行/并发/旧数据；web ReviewCard/看板分组/历史/digest；Playwright 四条；migration fixture。
- Inferential：
  - code review 确认三闸门顺序、fail-closed、无 supervisor 工具变更、无绝对路径/凭据泄漏。
  - ego-lite 证据包含：低风险任务自动通过后的 done 状态、任务历史/digest 记录、敏感路径任务的人审原因与 prefill、撤回后的 queued 状态。

## Negotiation Record

- Generator（第 1 轮）：提出“默认关闭”“低风险自动通过”“红线人审”“UI 更简单”“有记录可撤回”“测试全绿”六类宽泛标准。
- Evaluator（第 1 轮挑战）：
  1. “低风险”不可测 → 必须逐项列出三闸门原因码与阈值。
  2. “默认关闭”不可测 → 必须断言任务仍 review、无 auto_approve 审计。
  3. “UI 更简单”不可测 → 必须给出原因句、证据默认收起、一次点击、prefill、AC 折叠。
  4. “有记录可撤回”不可测 → 必须覆盖任务历史、digest、reopen、下一轮强制人审。
  5. “测试全绿”不可复核 → 必须给出具体命令与定向测试范围。
- Generator（第 2 轮）：按挑战改写为 12 条可二分判定标准，补 Boundary/Acceptance 传感器，并把“交付/验收员/历史人审”边界单列。
- Evaluator（第 2 轮挑战）：
  1. dry-run 与默认关闭容易混 → 增加“持久化但零审计/零状态变化”的单独标准。
  2. 阈值边界必须可测 → 明确 20/800 与 21/801。
  3. 旧数据兼容容易漏 → 增加 migration 与 null 回退标准。
  4. 证据容易被“测试通过”替代 → 单列 Playwright 四条与 ego-lite 真实链路。
- Generator（第 3 轮）：接受以上挑战，形成本文件 D1-D12。
- Evaluator（第 3 轮）：逐条检查均可由测试、命令或证据判定 yes/no；接受，无进一步挑战。
- Final consensus：以上 Definition of Done 为 M10 的完成定义。
