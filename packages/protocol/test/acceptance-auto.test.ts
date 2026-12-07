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
