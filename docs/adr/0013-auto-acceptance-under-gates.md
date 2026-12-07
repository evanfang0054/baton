# ADR 0013：自动验收在闸门与审计下允许

- **状态**：Accepted（2026-12-03）
- **日期**：2026-12-03
- **关联**：`docs/specs/2026-12-03-m10-acceptance-auto-sign-design.md`、`docs/specs/2026-11-21-m6-3-acceptance-evidence-design.md`、`docs/specs/2026-11-23-m8-attention-gate-authority-design.md`
- **取代**：ADR 0009 中“删除所有自动 approve 路径”的绝对表述；不取代“总管不能代批/代验收”

## 背景

ADR 0009 根据用户当时的明确要求，把验收闸门完全收回给人：

> 结束只能由我来。总管派的子代理去验收只是初步验收，最终验收需要我来判决和验证。

这条规则在 M6-3/M8 中被继续锁定：总管不能 approve/reject，验收员只给建议。

M10 迭代中，用户提供了「自动驾驶」产品的代签模型，并反馈 baton 的真实摩擦：

- 任务结束后仍必须进入详情逐项检查；
- AC 编辑、verify/diff 证据、override 理由让审批变成填表；
- 待验收卡多，人不知道哪些必须看；
- 低风险任务也消耗同样的注意力。

用户确认：允许在“低风险 + 证据齐全 + 固定红线”的前提下由系统代签，但必须默认关闭、按工作区开启、可审计、可撤回；总管仍然不能代批。

## 决定

- 新增工作区级 `policy.autoAcceptance.enabled`，默认 `false`；生效需同时满足 `workspace.trusted`、`policy.autopilot.enabled`、`!killSwitch`。
- 代签由 daemon 的纯策略 `evaluateAutoAcceptance` 执行，不由总管执行；不新增 supervisor 工具，总管仍不能 approve/reject。
- 只有三闸门全过才代签：程序预过滤 → 验收员事实 → 程序红线复核；任一失败/缺失/不确定都人审。
- 固定红线：verify 未过/跳过、AC 空或 fail/pending、验收员非 pass、必需产物缺失、未处理标注、大 diff（>20 文件或 ±800 行）、敏感路径（auth/payment/security/config/CI/migrations/控制面/agent 指令/依赖清单；rename 的 oldPath 同样检查）。
- 交付任务整体排除：manual gate 永远人审；gate=auto 继续走现有 delivery auto-gate。
- 验收员任务排除；任务一旦有人审通过/打回/reopen 记录，后续强制人审。
- 每次代签写审计（gate、reasons、policyVersion、contract/reportHash）；任务历史与 digest 可见；可一键 reopen。
- 默认关闭；旧数据 `decided_by=null` 按人审处理。

## 后果

**好处**

- 低风险任务不再消耗人的验收注意力；人只看异常与红线。
- 代签有固定闸门、审计、kill switch、reopen，不是静默自动通过。
- 总管权限边界不变；实现落在 core/daemon，可测试、可回滚。

**代价**

- 引入新的产品边界与策略复杂度；需要维护红线列表与阈值。
- 验收员误判仍可能造成错误代签；通过红线、独立验收员、审计与 reopen 缓解。
- 默认关闭意味着用户需要显式开启才能获得收益；设置文案必须解释生效条件。

**风险**

- 红线漏配或 diff 列表不可用可能放行高风险改动；采用 fail-closed 与显式路径列表，后续可配置化。
- 两个开关（autopilot + autoAcceptance）可能混淆；UI 明示生效条件。
- 代签循环；任何人审/reopen 后强制人审。

## 回滚

- 关闭 `policy.autoAcceptance.enabled` 即停止新代签；已代签任务保持 done，可通过 reopen 恢复。
- 代码回滚：删除 policy 开关与执行分支；`review.decided_by/auto_decision_json` 为增量列，可保留或 drop。
- 不改变任务状态机与既有 review 语义。
