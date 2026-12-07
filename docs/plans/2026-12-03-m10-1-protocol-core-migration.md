---
spec_ref: ../specs/2026-12-03-m10-acceptance-auto-sign-design.md
spec_topic: m10-acceptance-auto-sign
task_count: 3
estimated_phases: [tests, implementation, verification]
dod: "protocol 类型/策略开关/review 字段/digest 字段落库；core evaluateAutoAcceptance 三闸门矩阵与快照；migration 0018 可升级"
status: completed
---

# M10 Plan 1：protocol、core 闸门与 migration 0018

> **For agentic workers:** 使用 `agent-harness:subagent-driven-development`（推荐）或 `executing-plans` 按 task 执行。

**Goal:** 把自动验收的协议面、纯策略与持久化列先落地；本 plan 不接 daemon 执行、不改 UI。

**Architecture:** protocol 定义 `AutoAcceptanceFacts/Decision`、策略开关、review 两列与 digest 字段；core 用纯函数 `evaluateAutoAcceptance(facts, now)` 按三闸门输出原因码；daemon 只加 schema 两列、repository 映射与 migration 0018。没有 IO、没有审批执行。

**Tech Stack:** zod 4、vitest、drizzle-kit、better-sqlite3。

**Commit strategy:** 每个 task 末尾一次 commit。

---

### Task 1: protocol 类型、策略开关、review 与 digest 字段

Blocking: none
Slice type: tracer-bullet
Seam: `PolicySchema.parse` / `Review.parse` / `AutoAcceptanceDecision.parse`

**Files:**
- Create: `packages/protocol/src/acceptance-auto.ts`
- Modify: `packages/protocol/src/index.ts`
- Modify: `packages/protocol/src/policy.ts`
- Modify: `packages/protocol/src/automation.ts`
- Modify: `packages/protocol/src/entities/review.ts`
- Modify: `packages/protocol/src/transitions.ts`
- Test: `packages/protocol/test/acceptance-auto.test.ts`

**Interfaces:**
- Produces: `AutoAcceptanceGate`、`AutoAcceptanceReason`、`AutoAcceptanceFacts`、`AutoAcceptanceDecision`；`AutoAcceptancePolicy`；`Review.decidedBy`、`Review.autoDecision`；`DigestAutoAcceptedRef`、`DigestReport.autoAccepted`、`DigestReport.changes.autoAccepted`；approve transition 的 `decidedBy?: 'human' | 'auto'`。

- [x] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest'
import {
  AutoAcceptanceDecision,
  DigestReport,
  PolicySchema,
  Review,
  TaskTransitionEvent,
} from '../src/index.js'

const review = {
  id: 'r1',
  taskId: 't1',
  verdict: null,
  verifyExitCode: 0,
  verifyOutput: '',
  diffStat: { filesChanged: 0, insertions: 0, deletions: 0 },
  decidedAt: null,
}

describe('M10 protocol surface', () => {
  it('defaults autoAcceptance off', () => {
    expect(PolicySchema.parse({}).autoAcceptance.enabled).toBe(false)
  })

  it('defaults review decidedBy/autoDecision to null', () => {
    const parsed = Review.parse(review)
    expect(parsed.decidedBy).toBeNull()
    expect(parsed.autoDecision).toBeNull()
  })

  it('parses an auto acceptance decision', () => {
    const parsed = AutoAcceptanceDecision.parse({
      decision: 'human',
      gate: 'redline',
      reasons: ['sensitive_path'],
      evaluatedAt: 1,
      policyVersion: 'v1',
      contractId: 'c1',
      contractVersion: 1,
      contractRevision: 0,
      reportHash: 'h',
    })
    expect(parsed.reasons).toEqual(['sensitive_path'])
  })

  it('accepts decidedBy on approve transition', () => {
    expect(() =>
      TaskTransitionEvent.parse({ type: 'approve', reviewId: 'r1', decidedBy: 'auto' }),
    ).not.toThrow()
  })

  it('adds autoAccepted to digest report', () => {
    expect(DigestReport.shape.autoAccepted).toBeDefined()
    expect(DigestReport.shape.changes.shape.autoAccepted).toBeDefined()
  })
})
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @baton/protocol exec vitest run test/acceptance-auto.test.ts`
Expected: FAIL（类型/字段不存在）。

- [x] **Step 3: 实现**

`packages/protocol/src/acceptance-auto.ts`：

```ts
import { z } from 'zod'
import { Id, Timestamp } from './common.js'
import { ReviewVerdict, TaskStatus } from './enums.js'

export const AutoAcceptanceGate = z.enum(['prefilter', 'verifier', 'redline'])
export type AutoAcceptanceGate = z.infer<typeof AutoAcceptanceGate>

export const AutoAcceptanceReason = z.enum([
  'auto_acceptance_off',
  'workspace_untrusted',
  'autopilot_off',
  'kill_switch',
  'not_review',
  'verifier_task',
  'delivery_task',
  'prior_human_decision',
  'worktree_missing',
  'verifier_incomplete',
  'acceptance_missing',
  'acceptance_not_all_pass',
  'verifier_not_pass',
  'verify_not_passed',
  'verification_skipped',
  'artifact_missing',
  'open_annotations',
  'diff_unavailable',
  'diff_too_large',
  'sensitive_path',
  'dependency_change',
  'migration_change',
  'ci_change',
  'facts_unavailable',
  'evaluation_error',
])
export type AutoAcceptanceReason = z.infer<typeof AutoAcceptanceReason>

export const AutoAcceptanceDecision = z.object({
  decision: z.enum(['auto_approve', 'human']),
  gate: AutoAcceptanceGate.nullable(),
  reasons: z.array(AutoAcceptanceReason).max(32),
  evaluatedAt: Timestamp,
  policyVersion: z.string().min(1),
  contractId: Id.nullable(),
  contractVersion: z.number().int().positive().nullable(),
  contractRevision: z.number().int().nonnegative().nullable(),
  reportHash: z.string().min(1).nullable(),
})
export type AutoAcceptanceDecision = z.infer<typeof AutoAcceptanceDecision>

export const AutoAcceptanceFacts = z.object({
  policy: z.object({
    enabled: z.boolean(),
    autopilotEnabled: z.boolean(),
    policyVersion: z.string().min(1),
  }),
  workspaceTrusted: z.boolean(),
  killSwitch: z.boolean(),
  task: z.object({
    id: Id,
    status: TaskStatus,
    isVerifierTask: z.boolean(),
    deliveryId: Id.nullable(),
    hasWorktree: z.boolean(),
    hasPriorHumanDecision: z.boolean(),
  }),
  review: z.object({
    id: Id,
    verifyExitCode: z.number().int(),
    decidedBy: z.enum(['human', 'auto']).nullable(),
    verdict: ReviewVerdict.nullable(),
  }),
  verifier: z.object({
    runStatus: z.enum(['running', 'complete', 'failed']).nullable(),
    verdict: z.enum(['pass', 'fail', 'incomplete']).nullable(),
  }),
  acceptance: z
    .object({
      contractId: Id,
      contractVersion: z.number().int().positive(),
      contractRevision: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
      pass: z.number().int().nonnegative(),
      fail: z.number().int().nonnegative(),
      pending: z.number().int().nonnegative(),
      waived: z.number().int().nonnegative(),
      reportHash: z.string().min(1).nullable(),
    })
    .nullable(),
  artifactsMissing: z.array(z.string()).max(20),
  annotations: z.object({
    openTaskCount: z.number().int().nonnegative(),
    openDeliveryCount: z.number().int().nonnegative(),
  }),
  diff: z.object({
    available: z.boolean(),
    filesChanged: z.number().int().nonnegative(),
    insertions: z.number().int().nonnegative(),
    deletions: z.number().int().nonnegative(),
    files: z
      .array(z.object({ path: z.string().min(1), status: z.string().min(1) }))
      .max(500),
  }),
})
export type AutoAcceptanceFacts = z.infer<typeof AutoAcceptanceFacts>
```

`policy.ts`：

```ts
export const AutoAcceptancePolicy = z.object({
  enabled: z.boolean().default(false),
})
export const PolicySchema = z.object({
  verify: VerifyPolicy.default(() => VerifyPolicy.parse({})),
  approval: ApprovalPolicy.default(() => ApprovalPolicy.parse({})),
  autopilot: AutopilotPolicy.default(() => AutopilotPolicy.parse({})),
  autonomy: AutonomyPolicy.default(() => AutonomyPolicy.parse({})),
  autoAcceptance: AutoAcceptancePolicy.default(() => AutoAcceptancePolicy.parse({})),
})
```

`automation.ts`：`AutomationPolicyPatch` 增加

```ts
autoAcceptance: z.object({ enabled: z.boolean().optional() }).strict().optional(),
```

并增加：

```ts
export const DigestAutoAcceptedRef = z.object({
  taskId: Id,
  title: z.string().min(1),
  reviewId: Id,
  decidedAt: Timestamp,
  reasonSummary: z.string().max(200),
})
export type DigestAutoAcceptedRef = z.infer<typeof DigestAutoAcceptedRef>
```

`DigestReport` 增加 `autoAccepted: z.array(DigestAutoAcceptedRef).max(20).default([])`；`changes` 增加 `autoAccepted: z.number().int().nonnegative().default(0)`。

`entities/review.ts`：import `AutoAcceptanceDecision`，在 `Review` 增加：

```ts
decidedBy: z.enum(['human', 'auto']).nullable().default(null),
autoDecision: AutoAcceptanceDecision.nullable().default(null),
```

`transitions.ts`：approve 对象增加 `decidedBy: z.enum(['human', 'auto']).optional()`。

`index.ts`：增加 `export * from './acceptance-auto.js'`。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter @baton/protocol exec vitest run test/acceptance-auto.test.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/protocol/src/acceptance-auto.ts packages/protocol/src/index.ts packages/protocol/src/policy.ts packages/protocol/src/automation.ts packages/protocol/src/entities/review.ts packages/protocol/src/transitions.ts packages/protocol/test/acceptance-auto.test.ts
git commit -m "feat(protocol): 自动验收决策与 review 字段"
```

---

### Task 2: core `evaluateAutoAcceptance` 与 approve decidedBy

Blocking: Task 1
Slice type: tracer-bullet
Seam: `evaluateAutoAcceptance(facts, now)`

**Files:**
- Create: `packages/core/src/acceptance/auto-sign.ts`
- Modify: `packages/core/src/acceptance/index.ts`
- Modify: `packages/core/src/state-machine/types.ts`
- Modify: `packages/core/src/state-machine/effects.ts`
- Modify: `packages/core/src/state-machine/transition.ts`
- Test: `packages/core/test/acceptance-auto-sign.test.ts`

**Interfaces:**
- Consumes: `AutoAcceptanceFacts`、`AutoAcceptanceDecision`、`AutoAcceptanceReason`。
- Produces: `evaluateAutoAcceptance(facts: AutoAcceptanceFacts, now: number): AutoAcceptanceDecision`；`persistReviewVerdict` effect 带 `decidedBy?: 'human' | 'auto'`。

- [x] **Step 1: 写失败测试**

```ts
import { AutoAcceptanceFacts } from '@baton/protocol'
import type { AutoAcceptanceFacts as Facts } from '@baton/protocol'
import { describe, expect, it } from 'vitest'
import { evaluateAutoAcceptance } from '../src/index.js'

function baseFacts(): Facts {
  return AutoAcceptanceFacts.parse({
    policy: { enabled: true, autopilotEnabled: true, policyVersion: 'v1' },
    workspaceTrusted: true,
    killSwitch: false,
    task: {
      id: 't1',
      status: 'review',
      isVerifierTask: false,
      deliveryId: null,
      hasWorktree: true,
      hasPriorHumanDecision: false,
    },
    review: { id: 'r1', verifyExitCode: 0, decidedBy: null, verdict: null },
    verifier: { runStatus: 'complete', verdict: 'pass' },
    acceptance: {
      contractId: 'c1',
      contractVersion: 1,
      contractRevision: 1,
      total: 2,
      pass: 2,
      fail: 0,
      pending: 0,
      waived: 0,
      reportHash: 'h1',
    },
    artifactsMissing: [],
    annotations: { openTaskCount: 0, openDeliveryCount: 0 },
    diff: {
      available: true,
      filesChanged: 3,
      insertions: 40,
      deletions: 10,
      files: [
        { path: 'src/login.tsx', status: 'modified' },
        { path: 'src/login.test.tsx', status: 'added' },
        { path: 'src/api.ts', status: 'modified' },
      ],
    },
  })
}

function evaluate(mutate: (facts: Facts) => void = () => {}) {
  const facts = structuredClone(baseFacts())
  mutate(facts)
  return evaluateAutoAcceptance(facts, 1_000)
}

describe('evaluateAutoAcceptance', () => {
  it('auto approves when all gates pass', () => {
    const decision = evaluate()
    expect(decision.decision).toBe('auto_approve')
    expect(decision.gate).toBeNull()
    expect(decision.reasons).toEqual([])
  })

  it('blocks when feature is off', () => {
    const decision = evaluate((facts) => {
      facts.policy.enabled = false
    })
    expect(decision.decision).toBe('human')
    expect(decision.gate).toBe('prefilter')
    expect(decision.reasons).toContain('auto_acceptance_off')
  })

  it.each([
    ['workspace_untrusted', (f: Facts) => (f.workspaceTrusted = false)],
    ['autopilot_off', (f: Facts) => (f.policy.autopilotEnabled = false)],
    ['kill_switch', (f: Facts) => (f.killSwitch = true)],
    ['verifier_task', (f: Facts) => (f.task.isVerifierTask = true)],
    ['delivery_task', (f: Facts) => (f.task.deliveryId = 'd1')],
    ['prior_human_decision', (f: Facts) => (f.task.hasPriorHumanDecision = true)],
    ['worktree_missing', (f: Facts) => (f.task.hasWorktree = false)],
    ['verifier_incomplete', (f: Facts) => (f.verifier.runStatus = 'failed')],
    ['verifier_not_pass', (f: Facts) => (f.verifier.verdict = 'fail')],
    ['acceptance_missing', (f: Facts) => (f.acceptance = null)],
    ['acceptance_not_all_pass', (f: Facts) => (f.acceptance!.pending = 1)],
    ['artifact_missing', (f: Facts) => (f.artifactsMissing = ['report.md'])],
    ['verification_skipped', (f: Facts) => (f.review.verifyExitCode = -1)],
    ['verify_not_passed', (f: Facts) => (f.review.verifyExitCode = 1)],
    ['open_annotations', (f: Facts) => (f.annotations.openTaskCount = 1)],
    ['diff_unavailable', (f: Facts) => (f.diff.available = false)],
    ['diff_too_large', (f: Facts) => (f.diff.filesChanged = 21)],
    ['sensitive_path', (f: Facts) => (f.diff.files = [{ path: 'src/auth/login.ts', status: 'modified' }])],
    ['dependency_change', (f: Facts) => (f.diff.files = [{ path: 'package.json', status: 'modified' }])],
    ['migration_change', (f: Facts) => (f.diff.files = [{ path: 'migrations/0001.sql', status: 'added' }])],
    ['ci_change', (f: Facts) => (f.diff.files = [{ path: '.github/workflows/ci.yml', status: 'modified' }])],
  ])('blocks %s', (reason, mutate) => {
    const decision = evaluate(mutate)
    expect(decision.decision).toBe('human')
    expect(decision.reasons).toContain(reason)
  })

  it('allows 20 files and 800 changed lines', () => {
    const decision = evaluate((facts) => {
      facts.diff.filesChanged = 20
      facts.diff.insertions = 400
      facts.diff.deletions = 400
    })
    expect(decision.decision).toBe('auto_approve')
  })

  it('blocks 801 changed lines', () => {
    const decision = evaluate((facts) => {
      facts.diff.insertions = 401
      facts.diff.deletions = 400
    })
    expect(decision.reasons).toContain('diff_too_large')
  })

  it('uses relative path matching for auth/package/migration/ci', () => {
    for (const path of [
      'auth/login.ts',
      'packages/web/src/auth/login.ts',
      'package.json',
      'apps/daemon/migrations/0001.sql',
      '.github/workflows/ci.yml',
    ]) {
      const decision = evaluate((facts) => {
        facts.diff.files = [{ path, status: 'modified' }]
      })
      expect(decision.decision).toBe('human')
    }
  })
})
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @baton/core exec vitest run test/acceptance-auto-sign.test.ts`
Expected: FAIL（模块不存在）。

- [x] **Step 3: 实现 core 纯函数**

`auto-sign.ts` 关键结构：

```ts
import type { AutoAcceptanceDecision, AutoAcceptanceFacts, AutoAcceptanceReason } from '@baton/protocol'
import picomatch from 'picomatch'

export const AUTO_ACCEPTANCE_MAX_FILES = 20
export const AUTO_ACCEPTANCE_MAX_LINES = 800

const SENSITIVE_GLOBS = [
  '**/auth/**', 'auth/**',
  '**/payment/**', 'payment/**',
  '**/security/**', 'security/**',
  '**/config/**', 'config/**',
  '.github/**',
  '**/migrations/**', 'migrations/**',
  '**/migration/**', 'migration/**',
]
const DEPENDENCY_GLOBS = [
  'package.json', '**/package.json', 'pnpm-lock.yaml', '**/pnpm-lock.yaml',
  'pnpm-workspace.yaml', 'package-lock.json', 'yarn.lock', 'bun.lockb',
]
const MIGRATION_GLOBS = ['**/migrations/**', 'migrations/**', '**/migration/**', 'migration/**']
const CI_GLOBS = ['.github/**', '**/.gitlab-ci.yml', '**/Jenkinsfile', '**/azure-pipelines.yml', '**/.circleci/**']

function matches(path: string, globs: string[]): boolean {
  const normalized = path.replaceAll('\\', '/').replace(/^\.\//, '').toLowerCase()
  if (normalized.startsWith('/') || normalized.includes('..')) return true
  return globs.some((glob) => picomatch(glob, { dot: true })(normalized))
}

export function evaluateAutoAcceptance(facts: AutoAcceptanceFacts, now: number): AutoAcceptanceDecision {
  const reasons: AutoAcceptanceReason[] = []
  let gate: AutoAcceptanceDecision['gate'] = null
  const add = (value: AutoAcceptanceDecision['gate'], reason: AutoAcceptanceReason) => {
    reasons.push(reason)
    gate ??= value
  }
  // 门 1
  if (!facts.policy.enabled) add('prefilter', 'auto_acceptance_off')
  if (!facts.workspaceTrusted) add('prefilter', 'workspace_untrusted')
  if (!facts.policy.autopilotEnabled) add('prefilter', 'autopilot_off')
  if (facts.killSwitch) add('prefilter', 'kill_switch')
  if (facts.task.status !== 'review') add('prefilter', 'not_review')
  if (facts.task.isVerifierTask) add('prefilter', 'verifier_task')
  if (facts.task.deliveryId) add('prefilter', 'delivery_task')
  if (facts.task.hasPriorHumanDecision) add('prefilter', 'prior_human_decision')
  if (!facts.task.hasWorktree) add('prefilter', 'worktree_missing')
  // 门 2
  if (facts.verifier.runStatus !== 'complete') add('verifier', 'verifier_incomplete')
  if (facts.verifier.verdict !== 'pass') add('verifier', 'verifier_not_pass')
  const ac = facts.acceptance
  if (!ac || ac.total < 1 || ac.total > 8) add('verifier', 'acceptance_missing')
  else if (ac.fail > 0 || ac.pending > 0) add('verifier', 'acceptance_not_all_pass')
  if (facts.artifactsMissing.length > 0) add('verifier', 'artifact_missing')
  // 门 3
  if (facts.review.verifyExitCode === -1) add('redline', 'verification_skipped')
  else if (facts.review.verifyExitCode !== 0) add('redline', 'verify_not_passed')
  if (facts.annotations.openTaskCount > 0 || facts.annotations.openDeliveryCount > 0) add('redline', 'open_annotations')
  if (!facts.diff.available || (facts.diff.filesChanged > 0 && facts.diff.files.length === 0)) {
    add('redline', 'diff_unavailable')
  } else {
    if (facts.diff.filesChanged > AUTO_ACCEPTANCE_MAX_FILES) add('redline', 'diff_too_large')
    if (facts.diff.insertions + facts.diff.deletions > AUTO_ACCEPTANCE_MAX_LINES) add('redline', 'diff_too_large')
    for (const file of facts.diff.files) {
      if (matches(file.path, SENSITIVE_GLOBS)) add('redline', 'sensitive_path')
      if (matches(file.path, DEPENDENCY_GLOBS)) add('redline', 'dependency_change')
      if (matches(file.path, MIGRATION_GLOBS)) add('redline', 'migration_change')
      if (matches(file.path, CI_GLOBS)) add('redline', 'ci_change')
    }
  }
  return {
    decision: reasons.length === 0 ? 'auto_approve' : 'human',
    gate,
    reasons: [...new Set(reasons)],
    evaluatedAt: now,
    policyVersion: facts.policy.policyVersion,
    contractId: ac?.contractId ?? null,
    contractVersion: ac?.contractVersion ?? null,
    contractRevision: ac?.contractRevision ?? null,
    reportHash: ac?.reportHash ?? null,
  }
}
```

注意：`matches` 对绝对路径/`..` 返回 `true`，会命中 `sensitive_path`；测试要覆盖。

`acceptance/index.ts` 增加 `export * from './auto-sign.js'`。

state-machine：

```ts
// types.ts
| { type: 'persistReviewVerdict'; reviewId: string; verdict: ReviewVerdict; decidedBy?: 'human' | 'auto' }

// effects.ts
persistReviewVerdict: (reviewId, verdict, decidedBy = 'human'): TaskEffect => ({
  type: 'persistReviewVerdict', reviewId, verdict, decidedBy,
})

// transition.ts approve 分支
effects.persistReviewVerdict(event.reviewId, 'approved', event.decidedBy ?? 'human')
// reject 分支
effects.persistReviewVerdict(event.reviewId, 'rejected', 'human')
```

- [x] **Step 4: 跑测试**

Run: `pnpm --filter @baton/core exec vitest run test/acceptance-auto-sign.test.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/core/src/acceptance/auto-sign.ts packages/core/src/acceptance/index.ts packages/core/src/state-machine packages/core/test/acceptance-auto-sign.test.ts
git commit -m "feat(core): 自动验收三闸门纯策略"
```

---

### Task 3: migration 0018 与 review 持久化

Blocking: Task 1
Slice type: tracer-bullet
Seam: `getReviewByTask` 读出 `decidedBy/autoDecision`

**Files:**
- Modify: `apps/daemon/src/db/schema.ts`
- Modify: `apps/daemon/src/db/repositories.ts`
- Create: `apps/daemon/migrations/0018_m10_acceptance_auto_sign.sql`（由 drizzle-kit 生成后改名）
- Modify: `apps/daemon/migrations/meta/_journal.json` 与 `0018_snapshot.json`（drizzle-kit 生成）
- Test: `apps/daemon/test/migration-0018.test.ts`
- Test: `apps/daemon/test/review-auto-decision.test.ts`

**Interfaces:**
- Produces: `review.decided_by`、`review.auto_decision_json`；`Review.decidedBy/autoDecision` 映射；`updateReviewVerdict(tx, id, verdict, decidedAt, decidedBy?)`；`setReviewAutoDecision(db, reviewId, decision)`。

- [x] **Step 1: 写失败 migration 测试**

参考 `apps/daemon/test/migration-0017.test.ts`：只应用 0000..0017，插入一条 review，再应用 0018，断言：

```ts
const columns = raw.prepare("pragma table_info('review')").all() as Array<{ name: string }>
expect(columns.map((column) => column.name)).toEqual(
  expect.arrayContaining(['decided_by', 'auto_decision_json']),
)
const row = raw.prepare('select decided_by, auto_decision_json from review where id = ?').get('r1')
expect(row).toEqual({ decided_by: null, auto_decision_json: null })
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @evanfang0054/baton exec vitest run test/migration-0018.test.ts`
Expected: FAIL（列不存在）。

- [x] **Step 3: 实现**

`apps/daemon/src/db/schema.ts` 的 `review` 表增加：

```ts
decidedBy: text('decided_by'),
autoDecisionJson: text('auto_decision_json'),
```

生成迁移：

```bash
pnpm --filter @evanfang0054/baton exec drizzle-kit generate --name m10_acceptance_auto_sign
```

确认生成的 SQL 为：

```sql
ALTER TABLE `review` ADD `decided_by` text;
ALTER TABLE `review` ADD `auto_decision_json` text;
```

`repositories.ts`：

- `toReview` 增加：

```ts
decidedBy: (row.decidedBy as 'human' | 'auto' | null) ?? null,
autoDecision: parseAutoDecision(row.autoDecisionJson),
```

```ts
function parseAutoDecision(json: string | null): AutoAcceptanceDecision | null {
  if (!json) return null
  try {
    return AutoAcceptanceDecision.parse(JSON.parse(json))
  } catch {
    return null
  }
}
```

- `ReviewInsert` 改为：

```ts
type ReviewInsert = Omit<
  Review,
  'preliminaryVerdict' | 'preliminaryReason' | 'preliminaryAt' | 'decidedBy' | 'autoDecision'
>
```

`insertReview` 写入 `decidedBy: null, autoDecisionJson: null`。

- `updateReviewVerdict` 增加可选 `decidedBy`：

```ts
export function updateReviewVerdict(
  tx: Tx,
  id: string,
  verdict: ReviewVerdict,
  decidedAt: number,
  decidedBy: 'human' | 'auto' = 'human',
): void {
  tx.update(review).set({ verdict, decidedAt, decidedBy }).where(eq(review.id, id)).run()
}
```

- 新增：

```ts
export function setReviewAutoDecision(db: Db, reviewId: string, decision: AutoAcceptanceDecision): void {
  db.update(review)
    .set({ autoDecisionJson: JSON.stringify(decision) })
    .where(eq(review.id, reviewId))
    .run()
}
```

`apps/daemon/src/runtime/effects.ts` 的 `persistReviewVerdict` 调用改为：

```ts
updateReviewVerdict(tx, effect.reviewId, effect.verdict, ctx.now, effect.decidedBy ?? 'human')
```

- [x] **Step 4: 写 repository 测试并跑**

`apps/daemon/test/review-auto-decision.test.ts`：

```ts
import { createTestDb, seedTask } from './helpers/db.js'
import { getReview, insertReview, setReviewAutoDecision, updateReviewVerdict } from '../src/db/repositories.js'

it('persists decidedBy and autoDecision', () => {
  const { db } = createTestDb()
  const seeded = seedTask(db.raw)
  db.transaction((tx) => {
    insertReview(tx, {
      id: 'r1',
      taskId: seeded.taskId,
      verdict: null,
      verifyExitCode: 0,
      verifyOutput: '',
      diffStat: { filesChanged: 0, insertions: 0, deletions: 0 },
      decidedAt: null,
    })
  })
  db.transaction((tx) => updateReviewVerdict(tx, 'r1', 'approved', 10, 'auto'))
  setReviewAutoDecision(db, 'r1', {
    decision: 'auto_approve',
    gate: null,
    reasons: [],
    evaluatedAt: 9,
    policyVersion: 'v1',
    contractId: 'c1',
    contractVersion: 1,
    contractRevision: 0,
    reportHash: 'h',
  })
  const review = getReview(db, 'r1')
  expect(review?.decidedBy).toBe('auto')
  expect(review?.autoDecision?.decision).toBe('auto_approve')
})
```

Run:

```bash
pnpm --filter @evanfang0054/baton exec vitest run test/migration-0018.test.ts test/review-auto-decision.test.ts
```

Expected: PASS。

- [x] **Step 5: 跑全量 verify 并提交**

```bash
pnpm verify
git add apps/daemon/src/db/schema.ts apps/daemon/src/db/repositories.ts apps/daemon/src/runtime/effects.ts apps/daemon/migrations apps/daemon/test/migration-0018.test.ts apps/daemon/test/review-auto-decision.test.ts
git commit -m "feat(daemon): review 自动验收决策持久化与 migration 0018"
```

---

## Plan 1 完成条件

- `pnpm verify` 全绿。
- `evaluateAutoAcceptance` 的三闸门矩阵、阈值边界、路径分类、开关关闭、交付/验收员/历史人审排除全部有测试。
- `migration 0018` 在 fixture DB 上可升级；旧 review 读出 `decidedBy=null`、`autoDecision=null`。
- 不接 daemon 执行、不改 UI；默认关闭行为零变化。

## 执行记录（2026-12-03）

- `fac7b06` protocol：自动验收决策、策略开关、review/digest 字段。
- `bfcea33` core：三闸门纯策略 + approve `decidedBy`。
- `3148b14` daemon：review 持久化 + migration 0018；web 测试 fixture 兼容。
- `f654e4e` review 修复：oldPath、控制面/agent 指令、嵌套依赖、Windows 盘符、部分 diff fail-closed、AC/大小写/多原因矩阵、snapshot、delivery auto-gate `decidedBy='auto'`、automation patch 合并。
- 验证：`pnpm verify` 退出码 0；core 42 条自动验收测试通过；daemon 定向测试 16 条通过；code review 两轮均 PASS（Important 0）。

