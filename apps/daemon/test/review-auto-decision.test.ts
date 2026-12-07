import { describe, expect, it } from 'vitest'
import {
  getReview,
  insertReview,
  setReviewAutoDecision,
  updateReviewVerdict,
} from '../src/db/repositories.js'
import { createTestDb, seedTask } from './helpers/db.js'

describe('review auto acceptance persistence', () => {
  it('persists decidedBy and autoDecision', () => {
    const { db, raw } = createTestDb()
    const seeded = seedTask(raw)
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

  it('treats legacy null decidedBy as human and ignores broken json', () => {
    const { db, raw } = createTestDb()
    const seeded = seedTask(raw)
    db.transaction((tx) => {
      insertReview(tx, {
        id: 'r1',
        taskId: seeded.taskId,
        verdict: 'rejected',
        verifyExitCode: 0,
        verifyOutput: '',
        diffStat: { filesChanged: 0, insertions: 0, deletions: 0 },
        decidedAt: 1,
      })
    })
    raw
      .prepare('update review set decided_by = null, auto_decision_json = ? where id = ?')
      .run('{not-json', 'r1')
    const review = getReview(db, 'r1')
    expect(review?.decidedBy).toBeNull()
    expect(review?.autoDecision).toBeNull()
  })

  it('defaults decidedBy to human when not specified', () => {
    const { db, raw } = createTestDb()
    const seeded = seedTask(raw)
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
    db.transaction((tx) => updateReviewVerdict(tx, 'r1', 'approved', 10))
    expect(getReview(db, 'r1')?.decidedBy).toBe('human')
  })
})
