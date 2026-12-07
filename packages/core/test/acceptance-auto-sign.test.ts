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
    [
      'sensitive_path',
      (f: Facts) => (f.diff.files = [{ path: 'src/auth/login.ts', status: 'modified' }]),
    ],
    [
      'dependency_change',
      (f: Facts) => (f.diff.files = [{ path: 'package.json', status: 'modified' }]),
    ],
    [
      'migration_change',
      (f: Facts) => (f.diff.files = [{ path: 'migrations/0001.sql', status: 'added' }]),
    ],
    [
      'ci_change',
      (f: Facts) => (f.diff.files = [{ path: '.github/workflows/ci.yml', status: 'modified' }]),
    ],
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

  it('blocks when diff file list is missing but stat says files changed', () => {
    const decision = evaluate((facts) => {
      facts.diff.files = []
    })
    expect(decision.reasons).toContain('diff_unavailable')
  })

  it('treats absolute or escaping paths as sensitive', () => {
    for (const path of ['/tmp/secret.ts', '../outside.ts']) {
      const decision = evaluate((facts) => {
        facts.diff.files = [{ path, status: 'modified' }]
      })
      expect(decision.decision).toBe('human')
      expect(decision.reasons).toContain('sensitive_path')
    }
  })
})
