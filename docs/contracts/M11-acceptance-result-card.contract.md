# Sprint Contract: M11 验收成果卡 v1

## User-visible Outcome

任务进入待验收后，我先看到一张成果卡：做完了什么、证据够不够、为什么需要我；没有红线时点一次「通过」，有红线时在卡内补齐理由。完整报告、上下文和历史都收进「详情」，不需要先读一大段文字再找按钮。

## Definition of Done

- [x] 画布入口：`review` 任务的画布节点展示标题、结论句、证据 chips 与「验收」入口；不再以「查看证据」作为主操作。
- [x] 紧凑浮层：点「验收」打开成果卡浮层，不打开完整「阶段现场」；完整现场仍可从卡片「详情」进入。
- [x] 卡片首屏：标题、为什么需要我、结论句、证据 chips（校验 / AC / 改动量）、风险行（最多 2 条）、主动作。
- [x] 一键通过：无红线时点「通过」直接发送一次 `review.decide`，不弹二次确认。
- [x] 红线确认：有红线时在卡内展开预填理由，确认后才发送；理由可编辑，空理由不能提交。
- [x] 打回：卡内展开反馈输入与「附带上下文」开关，发送 `review.decide`，不跳详情。
- [x] 详情降级：完整验收报告、AC 编辑、上下文快照、自动化记录、历史、会话记录都在「详情」内；默认收起，动作不重复出现。
- [x] 任务详情：桌面右栏详情顶部是同一张成果卡，不再在底部重复一份带动作的 ReviewCard。
- [x] 事实派生：结论句与 chips 只由 `verifyExitCode`、AC counts、diffStat、verifier verdict、autoDecision reasons 派生；不调用模型、不新增 protocol、不改状态机。
- [x] 兼容：`autoDecision=null`、AC 为空、diff 不可用、verify skipped、artifact missing、旧 review 均有明确文案；验收员未出结论时 `通过` 降级为次要动作，但不堵死旧 review 的人工出口。
- [x] 移动端：成果卡首选展示，动作可用，详情可展开；不要求横向滚动。
- [x] 可访问性：卡片有可访问名称；通过/打回/详情可键盘到达；确认区展开后焦点进入理由输入；Esc 关闭浮层。
- [x] 工程门禁：`pnpm verify`、定向 e2e、`pnpm verify:full` 退出码 0；无新增依赖。

## Boundary Conditions

- Must support：现有 `review.decide` 参数、红线 override 理由、附带上下文打回、移动端、旧 DB 行。
- Must not break：状态机与 `task.status` 单写者；总管无 approve 工具；交付任务现有页面；现有验收测试语义。
- Performance：卡片不挂载 DiffViewer；详情收起时不请求 session events / diff。
- Security：不写绝对路径、token、env；卡片只展示已有 review/acceptance 数据。

## Acceptance Criteria

- Computational：`pnpm verify`、定向 Playwright 四条、`pnpm verify:full` 全绿。
- Inferential：code review 确认画布/右栏/浮层共用同一 model；无重复动作；详情默认收起；旧数据回退正常。
- Evidence：`docs/evidence/2026-12-07-m11-acceptance-card/` 含无红线、红线、详情、移动端截图。

## Negotiation Record

- 用户已确认：画布节点不直接通过；第一切片不改 protocol。
- 其余边界由本条约定固定，执行中不扩到批量通过或结构化验收员输出。
