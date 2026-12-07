# M11 验收成果卡证据

日期：2026-12-07
对应 spec：`docs/specs/2026-12-07-m11-acceptance-result-card-design.md`

## Playwright 回归

命令：

```bash
pnpm exec playwright test apps/web/e2e/acceptance-result-card.spec.ts
```

结果：`4 passed`。全量 `pnpm verify:full` 结果见执行记录。

覆盖：

1. 画布验收节点 → 成果卡 → 一键通过。
2. 敏感路径 → 卡内确认与预填理由 → 确认通过。
3. 详情默认收起，展开后可见完整验收报告，收起后再次隐藏。
4. 移动端首屏为成果卡，动作可用。

## 截图

- `result-card-one-click.png`：无红线成果卡，一次「通过」。
- `result-card-redline.png`：敏感路径卡内确认与预填理由。
- `result-card-details.png`：展开后的完整验收报告。
- `result-card-mobile.png`：移动端成果卡。
- `prototype-desktop.png`：设计原型（画布入口、无红线、红线、详情）。

## 脱敏

- 全部使用 `m6-helpers` 固定 mock 数据，项目/任务/路径均为虚构值。
- 截图未包含账号名、token、浏览器地址栏或本机绝对路径。
