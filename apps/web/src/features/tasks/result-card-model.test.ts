import type { ReviewView, TaskAcceptanceSummary } from '@baton/protocol'
import { describe, expect, it } from 'vitest'
import { buildAcceptanceResultCardModel } from './result-card-model'

function review(overrides: Partial<ReviewView> = {}): ReviewView {
  return {
    id: 'r1',
    taskId: 't1',
    verdict: null,
    verifyExitCode: 0,
    verifyOutput: 'ok',
    diffStat: { filesChanged: 1, insertions: 1, deletions: 0 },
    decidedAt: null,
    preliminaryVerdict: 'pass',
    preliminaryReason: 'VERDICT: PASS',
    preliminaryAt: 1,
    decidedBy: null,
    autoDecision: {
      decision: 'human',
      gate: 'prefilter',
      reasons: ['auto_acceptance_off'],
      evaluatedAt: 1,
      policyVersion: 'v1',
      contractId: 'c1',
      contractVersion: 1,
      contractRevision: 0,
      reportHash: 'h1',
    },
    diffAvailable: true,
    ...overrides,
  }
}

function acceptance(overrides: Partial<TaskAcceptanceSummary> = {}): TaskAcceptanceSummary {
  return {
    contractId: 'c1',
    version: 1,
    revision: 0,
    status: 'draft',
    counts: { total: 4, pass: 4, fail: 0, pending: 0, waived: 0 },
    verdict: 'pass',
    topFailures: [],
    ...overrides,
  }
}

const task = { title: '修复登录页', status: 'review' as const }

describe('buildAcceptanceResultCardModel', () => {
  it('builds a one-click card when all gates pass', () => {
    const model = buildAcceptanceResultCardModel({
      task,
      review: review(),
      acceptance: acceptance(),
    })
    expect(model.statusLabel).toBe('待你验收')
    expect(model.resultLine).toBe('校验通过 · 验收项 4/4 通过')
    expect(model.chips.map((chip) => chip.label)).toEqual(['校验 exit 0', 'AC 4/4', '1 文件 +1/-0'])
    expect(model.canDecide).toBe(true)
    expect(model.needsOverride).toBe(false)
    expect(model.whyMe).toContain('自动验收未开启')
    expect(model.riskLines).toEqual([])
  })

  it('surfaces verify failure as a redline', () => {
    const model = buildAcceptanceResultCardModel({
      task,
      review: review({ verifyExitCode: 1 }),
      acceptance: acceptance(),
    })
    expect(model.resultLine).toBe('校验未通过（exit 1）')
    expect(model.chips[0]).toEqual({ label: '校验 exit 1', tone: 'danger' })
    expect(model.needsOverride).toBe(true)
  })

  it('shows failing acceptance items first', () => {
    const model = buildAcceptanceResultCardModel({
      task,
      review: review(),
      acceptance: acceptance({
        counts: { total: 4, pass: 3, fail: 1, pending: 0, waived: 0 },
        verdict: 'fail',
        topFailures: [{ text: '深链参数未校验', evidence: 'test/login.test.ts' }],
      }),
    })
    expect(model.resultLine).toBe('AC 3/4 · 1 项未过')
    expect(model.chips[1]?.tone).toBe('danger')
    expect(model.riskLines[0]).toBe('未过项：深链参数未校验')
    expect(model.needsOverride).toBe(true)
  })

  it('treats a missing acceptance contract as undecidable evidence', () => {
    const model = buildAcceptanceResultCardModel({
      task,
      review: review(),
      acceptance: null,
    })
    expect(model.resultLine).toBe('校验通过 · 等待验收项')
    expect(model.chips[1]).toEqual({ label: '无验收项', tone: 'warning' })
  })

  it('marks diff unavailable', () => {
    const model = buildAcceptanceResultCardModel({
      task,
      review: review({ diffAvailable: false }),
      acceptance: acceptance(),
    })
    expect(model.chips[2]).toEqual({ label: '改动不可用', tone: 'warning' })
  })

  it('keeps approve available while the verifier is still running', () => {
    const model = buildAcceptanceResultCardModel({
      task,
      review: review({ preliminaryVerdict: null, autoDecision: null }),
      acceptance: acceptance(),
    })
    expect(model.canDecide).toBe(true)
    expect(model.evaluating).toBe(true)
    expect(model.resultLine).toBe('验收员初步验收进行中')
  })

  it('keeps legacy reviews with preliminary verdict decidable', () => {
    const model = buildAcceptanceResultCardModel({
      task,
      review: review({ autoDecision: null }),
      acceptance: acceptance(),
    })
    expect(model.canDecide).toBe(true)
    expect(model.whyMe).toBe('验收员已给出初步结论，等待你确认。')
  })

  it('highlights sensitive paths from auto decision reasons', () => {
    const model = buildAcceptanceResultCardModel({
      task,
      review: review({
        autoDecision: {
          decision: 'human',
          gate: 'redline',
          reasons: ['sensitive_path'],
          evaluatedAt: 1,
          policyVersion: 'v1',
          contractId: 'c1',
          contractVersion: 1,
          contractRevision: 0,
          reportHash: 'h1',
        },
      }),
      acceptance: acceptance(),
    })
    expect(model.whyMe).toBe('改动命中敏感路径')
    expect(model.riskLines).toEqual([])
  })

  it('renders decided auto approval without actions', () => {
    const model = buildAcceptanceResultCardModel({
      task: { ...task, status: 'done' },
      review: review({
        verdict: 'approved',
        decidedBy: 'auto',
        decidedAt: 2,
        autoDecision: {
          decision: 'auto_approve',
          gate: 'verifier',
          reasons: [],
          evaluatedAt: 2,
          policyVersion: 'v1',
          contractId: 'c1',
          contractVersion: 1,
          contractRevision: 0,
          reportHash: 'h1',
        },
      }),
      acceptance: acceptance(),
    })
    expect(model.statusLabel).toBe('自动通过')
    expect(model.canDecide).toBe(false)
    expect(model.resultLine).toBe('验收已通过')
  })

  it('does not treat delivery auto gates as auto acceptance', () => {
    const model = buildAcceptanceResultCardModel({
      task: { ...task, status: 'done' },
      review: review({ verdict: 'approved', decidedBy: 'auto', decidedAt: 2, autoDecision: null }),
      acceptance: acceptance(),
    })
    expect(model.statusLabel).toBe('已通过')
  })
})
