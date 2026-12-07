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

状态：见下方执行结论。

- 低风险真实任务：待执行或已记录阻塞原因。
- 敏感路径真实任务：待执行或已记录阻塞原因。
- 截图只保留脱敏后的页面；不写真实账号、token、绝对路径。

## 脱敏检查

- 自动化证据使用 `m6-helpers` 固定数据；任务/项目/路径均为虚构值。
- 截图未包含浏览器地址栏、账号名、token 或本机绝对路径。
