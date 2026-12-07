# M10 验收减负与自动代签证据

日期：2026-12-03（执行记录 2026-12-07）
对应 spec：`docs/specs/2026-12-03-m10-acceptance-auto-sign-design.md`

## Playwright 回归

命令：

```bash
pnpm exec playwright test apps/web/e2e/auto-acceptance.spec.ts
```

结果：`4 passed (8.3s)`。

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

状态：**blocked（推理网关不可用）**。

执行步骤：

1. 新建临时工作区 `m10-auto-demo`（git 仓库，仅 `package.json` 与 `README.md`），注册并信任。
2. 通过自动化接口开启 `autopilot` 与 `autoAcceptance`。
3. 通过 WS 创建任务：写 `m10-demo.txt`，校验命令 `test -f m10-demo.txt && grep -qx ok m10-demo.txt`，`workspaceMode=main`。
4. 两次尝试都在 Claude 回合失败：
   - 第一次会话事件：`API Error: 503 所有供应商已熔断，无可用渠道. ... check your inference gateway (127.0.0.1:15721)`，随后 `RUN_ERROR claude turn failed`。
   - 第二次任务进入 `running` 约 3 分钟后仍失败，`lastFailure.lastError = claude turn failed`，未生成 review。
5. 未发生自动验收，因此没有真实的 `review.auto_approve` / digest 截图可取证。

阻塞点：本机 Claude 推理网关（`127.0.0.1:15721`）返回 503，所有供应商熔断；不是 M10 代码路径失败。

清理：临时工作区已关闭 `autopilot` 与 `autoAcceptance` 并取消信任。

## 脱敏检查

- 自动化证据使用 `m6-helpers` 固定数据；任务/项目/路径均为虚构值。
- 截图未包含浏览器地址栏、账号名、token 或本机绝对路径。
- 真实链路只记录网关错误摘要，不写凭据、请求头或本机路径。
