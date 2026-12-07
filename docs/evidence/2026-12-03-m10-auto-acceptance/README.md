# M10 验收减负与自动代签证据

日期：2026-12-03（执行记录 2026-12-07）
对应 spec：`docs/specs/2026-12-03-m10-acceptance-auto-sign-design.md`

## Playwright 回归

命令：

```bash
pnpm exec playwright test apps/web/e2e/auto-acceptance.spec.ts
```

结果：`4 passed (8.3s)`。全量 `pnpm verify:full`：`63 passed`。

覆盖：

1. 低风险任务自动通过：已完成列显示「自动通过」，详情不再出现人审区。
2. 敏感路径：ReviewCard 显示「为什么需要我 / 改动命中敏感路径」，理由已预填。
3. 自动验收关闭：任务仍在待验收，显示「自动验收未开启」。
4. 汇报中的自动通过记录：点「撤回」发送 `task.reopen`，按钮变为「已撤回」。

截图（固定 mock 数据，只含虚构任务与项目名）：

- `playwright-01-auto-accepted.png`：已完成列的「自动通过」徽标。
- `playwright-02-sensitive-redline.png`：敏感路径人审与理由预填。
- `playwright-03-auto-acceptance-off.png`：开关关闭时仍是待验收。
- `playwright-04-digest-revoke.png`：汇报里的自动通过记录与撤回按钮。

## 真实链路（ego-lite + Claude）

状态：**passed**（推理网关恢复后复跑）。

环境：临时 git 工作区 `m10-auto-demo`，工作区已信任，`autopilot` 与 `autoAcceptance` 开启。
任务通过 WS 的 `task.create` + `task.enqueue` 创建，`engine=claude-sdk`，`workspaceMode=main`。

### 低风险代签

- 任务：写 `m10-demo.txt`（内容 `ok`），校验 `test -f m10-demo.txt && grep -qx ok m10-demo.txt`。
- 结果：任务 `done`；`review.decidedBy='auto'`，`verdict=approved`；`autoDecision=auto_approve`，gate `null`，reasons 空；AC 4/4。
- 审计：`review.auto_approve` 含 taskId、reviewId、authority、policyVersion、contract/reportHash。
- WS：`ws_event` 存在 `review.auto_decided`，payload 只带原因码与摘要。
- digest：`changes.autoAccepted=1`，`autoAccepted` 含任务、reviewId、decidedAt、reasonSummary。
- 截图：
  - `ego-01-board-auto-accepted.png`：Done 卡「自动通过」。
  - `ego-02-task-detail.png`：详情自动化记录与验收报告。
  - `ego-02-task-history.png`：历史「验收 · 退出码 0 自动通过」。
  - `ego-03-digest-auto-accepted.png`：总管汇报「本轮自动通过 1 件」与撤回。

### 撤回与下一轮强制人审

- 汇报点「撤回」→ 发送 `task.reopen`，按钮变「已撤回」，任务回到 `todo`（状态机 reopen 的既有落点；开启自动驾驶时可再入队）。
- 再次 `task.enqueue` 后：校验与验收员均通过（AC 4/4、初步验收 PASS），但 `autoDecision=human`，reasons 含 `prior_human_decision` 与 `sensitive_path`，未代签。
- 截图：
  - `ego-04-digest-revoked.png`：汇报按钮「已撤回」。
  - `ego-05-board-reopened.png`：任务回到待办，Done 卡的「自动通过」徽标消失。
  - `ego-07-reopen-forced-human.png`：ReviewCard「此前已有人审或重开；改动命中敏感路径」。

### 敏感路径人审

- 任务：写 `config/m10-sensitive.json`，校验 `test -f config/m10-sensitive.json`。
- 结果：任务保持 `review`；`autoDecision=human`，gate `redline`，reasons 含 `sensitive_path`。
- 截图：`ego-06-sensitive-human.png`：ReviewCard 显示「验收员未完成；验收员未通过；缺少验收项；改动命中敏感路径」。

### 清理

- 临时工作区已关闭 `autopilot` 与 `autoAcceptance`，并取消信任；失败/重开的演示任务未删除。

## 脱敏检查

- 自动化证据使用 `m6-helpers` 固定数据；任务/项目/路径均为虚构值。
- ego 截图隐藏了项目树与会话记录；裁剪了含真实测试项目名的左侧栏。
- 截图未包含浏览器地址栏、账号名、token 或本机绝对路径。
