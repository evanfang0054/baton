---
spec_topic: m10-acceptance-auto-sign
decision_summary: "M10 验收减负：人审一屏一键、dry-run 闸门原因、低风险自动代签 + 审计/digest/reopen；默认关闭、固定红线、总管仍不代批"
design_approved: true
user_approved_at: 2026-12-03T16:26:35+08:00
gates: [design-approved, user-review-passed]
status: spec-approved
spec_ref: 2026-11-23-m8-attention-gate-authority-design.md
domain_terms:
  [
    auto-acceptance,
    auto-sign,
    acceptance-gate,
    prefilter,
    verifier-verdict,
    red-line,
    dry-run,
    review-decided-by,
    digest-reopen,
  ]
---

# M10 验收减负与自动代签 v0 设计

> 回链：`docs/specs/2026-11-21-m6-3-acceptance-evidence-design.md`（AC 证据）、
> `docs/specs/2026-11-23-m8-attention-gate-authority-design.md`（注意力闸门与工作区授权）。
> 本 spec 显式修改 M6-3/M8“人做最终验收、总管不代批”的边界；变更记录见 `docs/adr/0013-auto-acceptance-under-gates.md`。

## 0. 文档信息

- **状态**：设计已确认（2026-12-03），spec 已审阅通过（2026-12-03）。
- **范围**：`packages/protocol/**`、`packages/core/**`、`apps/daemon/**`、`apps/web/**`、数据库 migration 0018、测试与 `docs/**`。
- **预期不改**：任务状态列表与转移语义；`task.status` 单写者；总管工具面与 prompt；交付 auto-gate 行为；工作区授权；AC 三表结构（仅 review 增加两列）；不新增依赖。
- **不在范围**：`waiting_input` 提问代答；工具审批代签；交付 manual gate 代签；按项目配置“签字点”的 UI；批量通过；外部推送；跨任务统计报表；验收员置信度模型；DAG/多 worker；SDK session resume。
- **命名**：本迭代叫 M10；核心概念是 **自动验收（auto-acceptance）**、**代签（auto-sign）**、**闸门（gate）**、**红线（red line）**、**dry-run**。
- **文档位置**：仓库没有 `docs/agent-harness/` 与 `scripts/validate-handoff.sh`，按既有约定落 `docs/specs/`、`docs/contracts/`、`docs/plans/`；验收用 `pnpm verify:full`。
- **ADR**：`docs/adr/0013-auto-acceptance-under-gates.md`。

## 1. 背景

### 1.1 用户问题

真实使用中，任务结束后人仍必须进入任务详情做验收，主要摩擦不是“按钮数量”，而是：

1. 验收清单每条要改状态、填证据，像在填表。
2. verify 输出、diff、证据太长，需要逐项扫。
3. AC 未全过时必须填通过理由 + 二次确认。
4. 待办/待验收卡太多，要逐个点。
5. 不知道哪些必须看、哪些可以跳过。

### 1.2 参考材料

用户提供的「自动驾驶」界面展示了一套可借鉴的代签模型：

- **门 1 程序预过滤**（不花模型额度）：这次停下来该不该审；
- **门 2 审核员**：读上下文，判断能不能替人回答/决定；
- **门 3 程序复核**（只能否决）：红线特征 + 程序检查 + 置信度；
- 全过 → **代签并继续**，进日报、可撤回；任一闸门拦下 → 推送给人，并说明“哪道门、为什么”；
- 按项目配置开关、审核员、签字点清单与近 14 天统计。

**参考价值判断**：三闸门、代签审计、日报撤回、按闸门解释原因值得借鉴；但图中的“置信度 ≥ 0.8”不建议照搬（未校准的置信度是假精度），图中的“审核员”在 baton 已由独立验收员承担，不需要再造一套判断链。

### 1.3 当前实现事实

- 正常情况（verify=0、AC 全过）验收只需 1 次点击「通过」（`apps/web/src/features/tasks/ReviewCard.tsx:281-293`）。
- 同一屏会展示 verify 输出、diff 统计、AC 计数、初步验收结论；AC 编辑是逐条“状态 + 文本 + 证据”三个字段（`apps/web/src/features/tasks/AcceptanceEditor.tsx:141-187`）。
- 只要 verify 未过、AC 为空/有 fail/pending，就变成 2 次点击 + 必填理由（`ReviewCard.tsx:171-220`、`acceptance-gate.ts:4-14`）。
- 验收员已经产出 preliminary verdict + AC + evidence（`apps/daemon/src/supervisor/service.ts`、`apps/daemon/src/runtime/acceptance-service.ts`），但人仍必须进入详情做最终决定。
- 工作区授权已在信任工作区 + 自动驾驶 + kill switch 关闭时自动批准非 deny 工具审批（M8）；真正剩下的人工停点就是验收。

### 1.4 边界冲突

M6-3 明确“自动验收/代验收”为非目标；M8 明确“总管不能代批；闸门卡按钮只能由人点击”。本迭代允许**系统策略**在低风险条件下代签，但：

- 总管仍然不能 approve/reject，不新增总管工具；
- 代签不是“总管代批”，而是 daemon 按固定闸门执行的策略；
- 默认关闭，工作区显式开启；审计、kill switch、撤回保留。

## 2. 目标与非目标

### 目标

1. 人审界面一屏结论、一键通过、证据默认收起、AC 编辑降级为可选、override 理由自动预填。
2. 每个待验收任务显示“为什么需要我”，来自真实闸门结果，而不是模糊文案。
3. 低风险任务在显式开启的工作区内自动验收通过；通过记录进入任务历史与 digest，可 reopen。
4. dry-run：即使自动验收关闭，也计算并持久化闸门结果，供 UI 与测试使用，不产生状态变化。
5. 固定红线、fail-closed、审计、kill switch；验收员失败/超时直接人审。
6. 交付 manual gate 永远人审；交付 auto-gate 继续走现有 delivery 逻辑。
7. 测试覆盖 core 矩阵、daemon 集成、web 组件、Playwright 与 ego-lite 真实链路。

### 非目标

- 不代答 `waiting_input` 提问；不代批工具审批。
- 不覆盖交付 manual gate。
- 不做按项目/签字点的配置 UI；v0 红线固定在 core。
- 不做批量通过、新页面/新路由、外部推送、统计报表。
- 不引入验收员置信度或第二次模型判断。
- 不改变任务状态机、不新增任务状态、不改变 `task.status` 单写者。

## 3. 已锁定决策

| # | 决策 | 结论 |
|---|---|---|
| D1 | 范围 | 只对普通任务的完成验收代签；工具审批沿用 M8 工作区授权；提问仍由人答 |
| D2 | 排期 | 同一迭代两个可回滚切片：人审减负 + dry-run → 代签执行 |
| D3 | 痛点 | 五项全解决：AC 填表、证据过长、override 必填、卡片过多、不知道看什么 |
| D4 | 判断者 | 现有验收员 verdict/AC + 程序红线；不新增模型、不引入置信度 |
| D5 | 撤回 | digest 日报 + 一键 reopen；不设宽限期 |
| D6 | 红线 | v0 固定一组硬红线，配置化后置 |
| D7 | 开启 | 工作区级开关，默认关闭；`trusted && autopilot.enabled && autoAcceptance.enabled && !killSwitch` |
| D8 | 交付 | manual gate 永远人审；gate=auto 沿用现有 delivery auto-gate |
| D9 | 重复 | 任务一旦有人审通过/打回/reopen 记录，下一轮强制人审 |
| D10 | 大 diff | 文件数 > 20 或 `insertions + deletions > 800` 强制人审 |
| D11 | 敏感路径 | `auth/`、`payment/`、`security/`、`.github/`、`config/`、`migrations/`、依赖清单/lockfile、`.baton` 控制面、agent 指令文件 |
| D12 | 未处理标注 | 任务关联 `open` 标注，或交付阶段 `openAnnotationCount > 0` |
| D13 | 时机 | 验收员 run 完成后评估一次；失败/超时直接人审，不重试 |
| D14 | 方案 | core 纯策略 + daemon 执行 + web 两切片（方案 A） |
| D15 | UX | 复用看板「需要我」与 ReviewCard，不新增页面；不做批量通过、不做签字点配置 UI |

## 4. 方案选择

### A（采用）core 纯策略 + daemon 执行 + web 两切片

- `packages/core` 增加 `evaluateAutoAcceptance(facts)` 纯函数，输出 `auto_approve | human` + 闸门 + 原因码。
- daemon 在验收员 run 完成后组装 facts、调用纯函数、持久化决策；开关生效且 `auto_approve` 时走现有 `applyTransition(approve)`。
- web 切片 1 消费决策结果重排人审界面；切片 2 接开关与代签记录。
- 优点：确定性、可测试、不碰总管权限；复用验收员与状态机；两片可独立回滚。

### B（未采用）只做 Web 智能收件箱 + 批量通过

- 不改边界，只聚合卡片、批量通过。
- 不采用原因：人仍必须进入并点击；没解决“每次都要进去”的核心痛点；无法体现代签价值。

### C（未采用）扩展现有 delivery `maybeAutoApprove` 到所有任务

- 复用交付自动闸门，加入红线，普通任务也走它。
- 不采用原因：验收策略被绑在 delivery service 上；普通任务没有 `deliveryId`，分支变脏；纯函数测试困难；交付与普通验收的语义不同。

## 5. 设计

### 5.1 边界、开关与执行者

- 新增工作区级 `policy.autoAcceptance.enabled`（默认 `false`）。它独立于现有 `policy.autopilot.enabled`；自动代签要求两者同时开启，且工作区可信、kill switch 关闭。
- 代签执行者是 **daemon 策略**，不是总管：
  - 不新增 supervisor 工具，总管 prompt 与工具面不变；
  - 总管仍然不能 approve/reject；
  - 代签审计 actor 为 `daemon`，authority 为 `auto-acceptance`。
- 通过后复用现有 `applyTransition(approve)`，不新增任务状态；`review.decidedBy='auto'`。
- 默认关闭 = 行为不变；只有显式开启且有新 review 时才可能代签。

### 5.2 三闸门

`evaluateAutoAcceptance(facts)` 是纯函数，按以下顺序求值：

**门 1 程序预过滤（prefilter）**

- `autoAcceptance.enabled === false` → `auto_acceptance_off`
- 工作区未信任 → `workspace_untrusted`
- `autopilot.enabled === false` → `autopilot_off`
- kill switch 打开 → `kill_switch`
- 任务不在 `review` → `not_review`
- 任务是验收员任务（`origin='supervisor-review'`）→ `verifier_task`
- 任务是交付任务（`deliveryId != null`）→ `delivery_task`
- 该任务已有任何人审决定或 reopen 记录 → `prior_human_decision`
  - 判定口径：历史 review 中 `verdict != null` 且 `decided_by IS NULL OR decided_by = 'human'`，或该任务存在 `reopen` 事件/审计；`decided_by='auto'` 的代签记录不算人审。
- worktree 模式下 worktree 路径缺失 → `worktree_missing`（main 模式没有 worktree 是正常路径）

**门 2 验收员事实（verifier）**

- 验收员 run 缺失或不是 `complete` → `verifier_incomplete`
- 验收员 verdict 不是 `pass` → `verifier_not_pass`
- 验收合同缺失 → `acceptance_missing`
- AC 条目数不在 1-8 → `acceptance_missing`
- 任一 AC `fail` 或 `pending` → `acceptance_not_all_pass`
- 必需产物缺失 → `artifact_missing`

**门 3 程序复核（redline，只能否决）**

- verify 退出码不是 0 → `verify_not_passed`
- verify 被跳过（`VERIFY_SKIPPED`）→ `verification_skipped`
- 任务关联 `open` 标注，或交付阶段 `openAnnotationCount > 0` → `open_annotations`
- diff 文件列表不可用 → `diff_unavailable`
- `filesChanged > 20` 或 `insertions + deletions > 800` → `diff_too_large`
- 改动命中敏感路径 → `sensitive_path`
- 改动包含依赖清单/lockfile → `dependency_change`
- 改动包含迁移目录 → `migration_change`
- 改动包含 CI 配置 → `ci_change`
- facts 组装失败/策略读取失败 → `facts_unavailable` / `evaluation_error`

> 交付任务在门 1 已整体排除；`openAnnotationCount` 事实仍保留用于事实完整性与后续交付扩展，v0 不因此放开交付任务。

**判定规则**

- `decision = 'auto_approve'` 当且仅当 `reasons` 为空。
- `gate` 取第一个命中闸门；`reasons` 保留全部命中原因，UI 可展示“主要 + 其他”。
- 开关关闭时仍计算门 2/门 3 的事实，便于 dry-run 展示；`gate` 仍为 `prefilter`，但 UI 优先展示实质原因，并在全部通过时显示“条件已满足；自动验收未开启”。
- 任一事实无法确定（diff 列表、策略读取、验收数据）→ 人审，不允许猜测放行。

**敏感路径固定列表**

- 任意层级：`**/auth/**`、`**/payment/**`、`**/security/**`、`**/config/**`、`**/migrations/**`、`**/migration/**`
- 仓库根：`.github/**`、`config/**`
- 控制面：`.baton/policy.json`、`.baton/skills/**`、`.baton/playbooks/**`、`.claude/**`、`**/CLAUDE.md`、`**/AGENTS.md`
- 依赖：`package.json`、`**/package.json`、`pnpm-lock.yaml`、`**/pnpm-lock.yaml`、`pnpm-workspace.yaml`、`**/pnpm-workspace.yaml`、`package-lock.json`、`**/package-lock.json`、`yarn.lock`、`**/yarn.lock`、`bun.lockb`、`**/bun.lockb`、`requirements.txt`、`**/requirements.txt`、`go.mod`、`**/go.mod`、`Cargo.toml`、`**/Cargo.toml`
- CI：`.github/**`、`**/.gitlab-ci.yml`、`**/Jenkinsfile`、`**/azure-pipelines.yml`、`**/.circleci/**`

路径统一转为 workspace 相对路径、`/` 分隔、小写匹配；越界路径、Windows 盘符绝对路径视为 `sensitive_path`。rename/copy 必须同时检查 `path` 与 `oldPath`，避免从敏感目录改名绕过。diff 文件列表不足 `filesChanged` 时视为 `diff_unavailable`，不猜测放行。

### 5.3 人审 UX

**5.3.1 入口与收件箱**

- 不新增页面/路由；复用看板「需要我」筛选、`BoardRail` 的「待验收」计数与任务详情 `ReviewCard`。
- 自动通过的验收不再出现在「需要我」；待验收卡按“为什么需要我”分组排序：校验未过 / 验收项未过 / 验收员未通过 / 红线 / 自动验收未开启。
- 看板顶部显示“今日自动通过 N 单”，点击可查看 digest 中的自动通过记录。

**5.3.2 ReviewCard 一屏**

- 头部：`为什么需要我` 原因句，来自 `autoDecision.gate/reasons`。例：“验收员 PASS，但改动命中 auth/，需要你确认”。
- 摘要行：verify 状态、AC `pass/total`、最严重失败项、diff 文件/行数、等待时长。
- 默认只读；`查看证据` 才展开 verify 输出、diff、AC 明细与初步验收。
- 主操作：`通过`（无红线时 1 click）；`打回` 需反馈。
- 红线 override：`通过` 打开确认区，理由由系统按事实预填（如“人确认：verify 未通过；AC 2 项未过”），人可改；确认按钮 `确认通过`。
- AC 编辑折叠为 `修改验收项`，默认只读；不再占据主流程。
- 状态不只靠颜色：原因文字 + 图标；键盘可达、焦点可见；自动通过结果用 `aria-live` 宣告。

**5.3.3 自动通过记录**

- 任务历史新增“自动验收通过”条目，含 gate 结果、原因摘要、policyVersion、决定时间。
- digest 顶部“自动通过 N 单”，列出任务标题 + 原因摘要 + `撤回`（复用 `task.reopen`）；撤回后下一轮强制人审。
- 看板 Done 卡片显示“自动通过”徽标（文字 + 图标）。
- 没有总管会话时，任务历史仍可看到记录；digest 只是增强，不是唯一真相源。

**5.3.4 移动端**

- 同一套 ReviewCard；AC 编辑仍不提供；证据可展开；自动通过记录在任务历史可见。

**5.3.5 不做**

- 不做批量通过；不做新页面/新路由；不做按项目签字点配置 UI；不做外部推送。

### 5.4 dry-run 与双切片

- **切片 1（人审减负 + dry-run）**：验收员 run 完成/失败后，daemon 始终计算并持久化 `review.autoDecision`，但绝不执行 approve。UI 从第一天显示真实闸门原因。
- **切片 2（代签执行）**：接线 `policy.autoAcceptance.enabled`，`decision='auto_approve'` 时执行 approve、审计、digest、reopen、看板徽标。
- dry-run 不写审计，避免关闭状态下产生噪音；只在开启且实际尝试执行时写 `review.auto_approve` / `review.auto_sign_skipped`。

### 5.5 执行流、时机与并发

1. 任务进入 `review`，daemon 照旧派验收员（M8 行为不变）。
2. 验收员 run `complete` 或 `failed` 后，daemon 组装 facts → 调 `evaluateAutoAcceptance` → 持久化 `review.autoDecision`。
3. 若验收员派发失败、worktree 缺失、kill switch 打开，也持久化对应人审原因（能评估就评估；不能评估写 `facts_unavailable`）。
4. 若开关生效且 `auto_approve`：调用 `applyTransition(taskId, { type: 'approve', reviewId })`，同一事务写审计；成功后 `decidedBy='auto'`。
5. 若人已先决定：`applyTransition` 返回 `already_decided`；代签 no-op，写 `review.auto_sign_skipped`。不双写。现有 `decideReview` 在人工通过/打回时写 `decidedBy='human'`；旧数据 null 视为人审。
6. 一个 review 只评估一次；不因标注/文件后续变化自动重新代签。被拦后由人处理。
7. 验收员失败/超时不重试；直接人审。

### 5.6 审计、事件与 digest

- 审计：
  - `review.auto_approve`：taskId、reviewId、gate、reasons、policyVersion、contractId/version/revision、reportHash、diffStat。
  - `review.auto_sign_skipped`：同上 + 跳过原因（含 `already_decided`、`evaluation_error`）。
- WS 事件：`review.auto_decided { taskId, reviewId, decision, gate, reasons, decidedBy }`；只带原因码与摘要，不带证据正文。
- digest：
  - `changes.autoAccepted` 计数；
  - `autoAccepted` 数组（最多 20）：taskId、title、reviewId、decidedAt、reasonSummary（≤200 字）。
- 任务历史从 review 历史（`decidedBy` / `autoDecision`）派生“自动验收通过”条目；不新增历史表。

## 6. 协议、API、DB 与迁移

### 6.1 protocol

- `packages/protocol/src/policy.ts`：
  - 新增 `AutoAcceptancePolicy = z.object({ enabled: z.boolean().default(false) })`；
  - `PolicySchema` 增加 `autoAcceptance`。
- `packages/protocol/src/automation.ts`：
  - `AutomationPolicyPatch` 增加 `autoAcceptance: { enabled?: boolean }`；
  - `DigestReport` 增加 `autoAccepted: DigestAutoAcceptedRef[]`（最多 20）与 `changes.autoAccepted`。
- `packages/protocol/src/entities/review.ts`：
  - `Review` 增加 `decidedBy: z.enum(['human','auto']).nullable().default(null)`；
  - `Review` 增加 `autoDecision: AutoAcceptanceDecision.nullable().default(null)`。
- 新增 `packages/protocol/src/acceptance-auto.ts`：
  - `AutoAcceptanceGate`、`AutoAcceptanceReason`、`AutoAcceptanceFacts`、`AutoAcceptanceDecision`，全部 `z.infer`。
- `ReviewView` 自动继承新字段；`TaskDetailResponse.review` 因此带 `decidedBy`/`autoDecision`。
- 不新增 supervisor 工具；工具数不变。

### 6.2 DB migration 0018

```sql
ALTER TABLE review ADD COLUMN decided_by TEXT;
ALTER TABLE review ADD COLUMN auto_decision_json TEXT;
```

- `decided_by` 为 null 表示旧数据/人审；新代码显式写 `human` 或 `auto`。
- `auto_decision_json` 存 `AutoAcceptanceDecision` 的 JSON；解析失败按 null 处理并记录 `evaluation_error`。
- 不新增表、不改 task 表、不回填、不改变事件表只追加语义。
- 回滚：drop 两列；不影响既有 review 行为。

### 6.3 HTTP

- `GET /api/tasks/:id` 直接返回新字段，无新路由。
- `GET /api/workspaces/:id/automation` 返回 `policy.autoAcceptance`；`PATCH` 同路由可读写该开关。
- digest 由现有 `POST /api/workspaces/:id/digest` 生成并落 notice；前端通过现有 `listNotices` 读取 `autoAccepted`，不新增 digest 路由。
- 不新增 `GET /api/tasks/:id/auto-acceptance`；决策随 review 返回，避免额外请求。

### 6.4 兼容

- 旧 review：`decided_by=null` 视为人审；`auto_decision_json=null` 视为未评估，ReviewCard 回退到现有证据展示。
- 旧 policy 文件：`autoAcceptance` 缺失按默认 `false`。
- 旧 digest notice：`autoAccepted` 缺失按空数组；不报错。
- 旧客户端：忽略新字段；`review.decide` 行为不变。

## 7. 错误处理

| 场景 | 行为 |
|---|---|
| 策略读取失败 | fail-closed：人审；`facts_unavailable`；记录日志，不崩溃 |
| diff 文件列表不可用 | 人审；`diff_unavailable`；不允许“无文件=放行” |
| 验收数据缺失/解析失败 | 人审；`acceptance_missing` / `evaluation_error` |
| 验收员失败/超时 | 人审；`verifier_incomplete`；不重试 |
| 验收员 verdict=pass 但 AC fail/pending | 人审；`acceptance_not_all_pass`（红线优先于 verdict） |
| 任务已被人决定 | `already_decided`；no-op；写 `review.auto_sign_skipped` |
| 自动通过时状态已变 | `applyTransition` 返回错误；no-op；不重试 |
| kill switch 打开 | 人审；`kill_switch`；不执行 |
| 工作区未信任/开关关闭 | 人审；对应 reason；不执行 |
| 路径越界/绝对路径 | `sensitive_path`；人审 |
| digest 生成失败 | 任务历史仍可用；代签不回滚；日志记录 |
| 交付任务 | `delivery_task`；人审；不调用新代签 |

## 8. 安全与隐私

- 默认关闭；开启需要工作区信任 + 自动驾驶 + 显式自动验收开关；kill switch 立即回到人审。
- 代签只对“证据齐全、无红线”的任务；deny/敏感路径/失败优先。
- 所有自动决定写审计；审计含原因码、policyVersion、contract/reportHash，不含证据正文、transcript、diff 正文。
- 原因中的路径一律 workspace 相对路径；越界显示 `<external>`；不写绝对路径、用户名、token、env。
- WS 事件与 digest 只带原因码/摘要，不带 AC 正文或 diff。
- 前端不把敏感信息放 localStorage；截图验收前检查路径栏、用户名、token。
- 总管仍无 approve/reject 工具；模型无法通过文本伪造代签。

## 9. 测试与验收

### 9.1 core 矩阵

- `evaluateAutoAcceptance`：
  - 全过 → `auto_approve`，gate null；
  - 每个 reason 单独命中 → `human` + 对应 gate；
  - 多原因 → 首个 gate + 全部 reasons；
  - 开关关闭但其余全过 → `human` + `auto_acceptance_off`（UI 文案可提示条件已满足）；
  - 开关关闭且红线命中 → reasons 同时包含开关与红线；
  - 20/21 文件、800/801 行、AC 1/8/9 边界；
  - 敏感路径每个分类；大小写/相对路径/越界路径/Windows 盘符；rename/copy 的 oldPath；
  - 控制面 `.baton` / `.claude` / `CLAUDE.md` / `AGENTS.md`；嵌套 lockfile 与非 Node 依赖；
  - 标注、历史人审、reopen、交付任务、验收员任务、worktree 模式缺路径；
  - diff 不可用、部分文件列表、策略读取失败 → fail-closed。
- 快照测试：facts → decision 的稳定 JSON（全过 + 多原因各一份）。

### 9.2 daemon 集成

- 验收员完成 → 持久化 `autoDecision`；开关关闭不 approve、不写审计。
- 开关开启 + 全过 → approve、`decidedBy='auto'`、审计 `review.auto_approve`、WS 事件。
- 开关开启 + 红线 → 人审、审计 `review.auto_sign_skipped`、状态仍 `review`。
- 人已 decide → 代签 `already_decided` no-op。
- 验收员失败/超时/缺 worktree → 人审原因持久化。
- kill switch、工作区未信任、autopilot 关闭 → 人审。
- digest 生成含 `autoAccepted`；任务历史可见。
- 旧数据（null 列）兼容。
- 总管工具面快照不变。

### 9.3 web 组件

- ReviewCard：一屏摘要、证据默认收起、`为什么需要我`、1 click 通过、override 预填、AC 编辑折叠、移动端。
- 看板「需要我」：自动通过不出现；待验收按原因分组/排序。
- 任务历史/digest：自动通过记录 + 撤回。
- 自动化设置：显示 `autoAcceptance` 开关与“需同时开启自动驾驶”的说明。

### 9.4 Playwright

- fake 适配器脚本：低风险任务 → 验收员 PASS/AC 全过 → 自动通过；断言状态 done、审计、digest、ReviewCard 不再出现。
- 高风险任务（敏感路径/大 diff/AC fail/verify fail）→ 人审；断言原因与 override 预填。
- 开关关闭 → 状态不变；开启后同一任务代签。
- 撤回：digest 点撤回 → reopen → 下一轮强制人审。
- 旧 review 字段缺失 → UI 回退正常。

### 9.5 ego-lite + 真实 Claude

- 信任工作区 + 自动驾驶 + 自动验收开启。
- 低风险真实任务 → 验收员 PASS → 自动通过 → 任务历史 + digest 可见。
- 敏感路径任务 → 人审；ReviewCard 显示原因；override 通过。
- digest 撤回 → reopen → 再次 review 强制人审。
- 证据落 `docs/evidence/2026-12-03-m10-auto-acceptance/`，截图按脱敏规则处理。

### 9.6 命令

`pnpm verify`、`pnpm verify:full`、`pnpm pack:check`、`pnpm check:boundaries`、`pnpm check:protocol`、`pnpm format:check` 全绿。

## 10. 实施切片

1. **Plan 1 protocol + core + migration 0018**：新增类型、`evaluateAutoAcceptance`、review 两列、digest 字段、单测与快照；落 `docs/contracts/M10-acceptance-auto-sign.contract.md`。
2. **Plan 2 daemon dry-run**：facts 组装、验收员完成/失败钩子、持久化决策、旧数据兼容、集成测试；不执行 approve。
3. **Plan 3 web 人审减负**：ReviewCard 一屏、证据收起、override 预填、AC 编辑折叠、看板分组/排序、任务历史、组件测试。
4. **Plan 4 daemon 代签执行**：policy 开关、执行 approve、审计、WS 事件、digest、reopen 记录、看板徽标、集成测试。
5. **Plan 5 e2e + evidence**：Playwright 全链路、ego-lite 真实 Claude、证据、docs 索引与收口。

依赖：2 依赖 1；3 依赖 1+2；4 依赖 2；5 依赖 3+4。
切片 1 = Plan 1-3；切片 2 = Plan 4-5。每片独立可回滚。

## 11. 风险与后置

| 风险 | 影响 | 缓解 |
|---|---|---|
| 代签过宽 | 坏交付被自动通过 | 默认关闭、固定红线、fail-closed、审计、reopen |
| 敏感路径漏配 | 高风险改动被放行 | 显式 glob 列表；diff 不可用直接人审；后续可配置 |
| 验收员假 PASS | 错误代签 | 独立验收员 + AC 证据 + 红线 + 人事后 reopen |
| 双开关混淆 | 用户以为开启但未生效 | 自动化弹窗明示“需同时开启自动驾驶”；显示生效状态 |
| digest 依赖总管 | 无总管时看不到记录 | 任务历史兜底；digest 只是增强 |
| dry-run 写入开销 | 每次 review 多一次计算 | 纯函数 + 本地 DB，无网络；仅验收员完成后一次 |
| 旧数据解析失败 | UI 报错 | null 兼容；解析失败视为未评估 |
| 代签循环 | 反复 reopen/重跑被自动通过 | 任一人审/reopen 后强制人审 |
| 交付 auto-gate 冲突 | 双重通过 | 新代签排除所有交付任务；delivery 逻辑不变 |

**后置**：提问代答、工具审批签字点、交付 manual gate 配置化、按项目配置红线/签字点 UI、批量通过、外部推送、跨任务统计。

## 12. DoD

1. 默认关闭时行为完全不变；旧数据兼容。
2. 开启后，只有三闸门全过才代签；任一红线/失败/缺失都人审。
3. 每个自动决定有审计、事件、任务历史；digest 可见并可 reopen。
4. kill switch、工作区未信任、autopilot 关闭、交付任务、验收员任务、历史人审均阻止代签。
5. ReviewCard 一屏、一键、证据收起、override 预填、AC 编辑折叠；无红线无需手动填表。
6. 看板「需要我」不再出现自动通过任务；待验收按原因分组。
7. 总管工具面与 prompt 不变；总管不能 approve/reject。
8. migration 0018 在 fixture DB 升级验证通过；回滚安全。
9. `pnpm verify:full`、`pack:check`、boundaries/protocol/format 全绿。
10. ego-lite 真实链路证据落盘并脱敏。

## 13. 评审记录

- 2026-12-03：第一轮 5 个决策：范围=只验收代签；排期=同迭代两切片；五项痛点全选；判断者=验收员+程序红线；撤回=digest+reopen。
- 2026-12-03：第二轮 4 个决策：红线=固定一组；开启=工作区默认关闭；阈值=20 文件/±800 行；敏感路径=全集合；标注=任务/交付 open；时机=验收员完成后一次。
- 2026-12-03：第三轮 2 个决策：交付 manual gate 永远人审；有人审记录后禁用代签。
- 2026-12-03：方案选择：A（core 纯策略 + daemon 执行 + web 两切片）。
- 2026-12-03：设计逐节确认：边界与三闸门、人审 UX、数据/测试/切片均通过。
- 2026-12-03：code review 修复：rename/copy oldPath 红线、`.baton`/`.claude`/agent 指令文件、嵌套与非 Node 依赖清单、Windows 盘符、部分 diff 列表 fail-closed、AC/大小写/多原因/开关关闭矩阵、snapshot、delivery auto-gate `decidedBy='auto'`、automation patch 合并 `autoAcceptance`、human 默认 `decidedBy` 断言。
- 2026-12-03：Plan 2 code review 修复：当前 review 与 run 绑定、one-evaluation、reopen 落 todo 的判定、main 模式 worktree 语义、策略读取失败 reason 对齐 `facts_unavailable`。
