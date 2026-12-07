---
spec_ref: ../specs/2026-12-03-m10-acceptance-auto-sign-design.md
spec_topic: m10-acceptance-auto-sign
status: active
---

# M10 验收减负与自动代签实施执行图

> 对应 spec：`docs/specs/2026-12-03-m10-acceptance-auto-sign-design.md`
> 对应 contract：`docs/contracts/M10-acceptance-auto-sign.contract.md`
> 这是目录级执行图；每个 plan 独立确认、独立验证、独立提交。

## 计划拆分

| # | Plan | 产出 | 依赖 | 验证门 |
| - | ---- | ---- | ---- | ------ |
| 1 | `2026-12-03-m10-1-protocol-core-migration.md` | protocol 类型/策略开关/review 字段/digest 字段；core `evaluateAutoAcceptance`；migration 0018 | 无 | protocol/core 单测 + migration 0018 + `pnpm verify` |
| 2 | `2026-12-03-m10-2-daemon-dry-run.md` | daemon facts 组装、验收员完成后持久化 `autoDecision`；不执行 approve | Plan 1 | daemon dry-run 集成测试 + `pnpm verify` |
| 3 | `2026-12-03-m10-3-web-review-ux.md` | ReviewCard 一屏、证据收起、override 预填、AC 编辑折叠、看板分组/排序、任务历史 | Plan 1+2 | web 组件测试 + Playwright 状态展示 + 截图 |
| 4 | `2026-12-03-m10-4-daemon-auto-sign.md` | autoAcceptance 开关、执行 approve、审计、WS 事件、digest、reopen 记录、看板徽标 | Plan 2 | daemon 执行/并发/kill switch + `pnpm verify` |
| 5 | `2026-12-03-m10-5-e2e-evidence.md` | Playwright 四条、ego-lite + 真实 Claude、证据与文档收口 | Plan 3+4 | `pnpm verify:full` + 真实 ego 证据 |

## 依赖链

```
M10-1 → M10-2 → M10-3 → M10-4 → M10-5
```

- M10-2 依赖 M10-1 的 protocol/core 类型与 review 持久化。
- M10-3 依赖 M10-2 的 dry-run `autoDecision`，才能显示真实“为什么需要我”。
- M10-4 依赖 M10-2 的 dry-run 决策与 M10-1 的开关。
- M10-5 最后做，汇总 Playwright 与真实链路证据。

## 确认门

1. 每个 plan 结束：`pnpm verify` 全绿；本 plan 的定向测试通过；贴真实输出。
2. M10-1 结束：core 闸门矩阵与快照通过；migration 0018 在 fixture DB 升级成功。
3. M10-2 结束：开关关闭时 review 仍 review、无 auto_approve 审计；`autoDecision` 已持久化。
4. M10-3 结束：ReviewCard 一屏/折叠/预填/一次点击通过；看板与移动端可用；附截图。
5. M10-4 结束：低风险代签、红线人审、kill switch、并发 already_decided、digest/reopen 全部通过。
6. M10-5 结束：`pnpm verify:full`；ego-lite 真实链路；证据落 `docs/evidence/2026-12-03-m10-auto-acceptance/`。
7. 每个 plan 完成后把 frontmatter `status` 改为 `completed`，再创建下一个 plan；同一时间只保留 1 个 active plan。

## GDD

用户未选择正式 GDD；以 sprint contract 的 12 条 DoD + 每个 task 的 TDD/typecheck/e2e 作为 gate tree。若执行中出现跨层契约歧义，暂停并先补 GDD。

## 提交策略

沿用仓库惯例：每个 task 完成即 commit；commit message 使用 Conventional Commits；每个 commit 必须可独立回滚。

## 当前状态

- M10 spec：已批准并提交（分支 `docs/m10-acceptance-auto-sign`）。
- M10 contract：已提交。
- M10-1 plan：已完成（protocol/core/migration 0018；`pnpm verify` 全绿；code review PASS）。
- M10-2 plan：已完成（diff captureFailed、AutoSignService dry-run、supervisor 接线；code review PASS）。
- M10-3 plan：已完成（ReviewCard 一屏/证据折叠/理由预填、AC 编辑折叠；`pnpm verify` 全绿）。
- M10-4 plan：已完成（代签执行、事务内审计与 `review.auto_decided`、digest、看板徽标；评审 Critical/Important 已修）。
- M10-5：已完成（Playwright 四条与证据落盘；ego-lite 真实链路因本机推理网关 503 阻塞，已记录在证据 README）。
