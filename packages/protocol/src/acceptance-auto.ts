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
      .array(
        z.object({
          path: z.string().min(1),
          oldPath: z.string().min(1).optional(),
          status: z.string().min(1),
        }),
      )
      .max(500),
  }),
})
export type AutoAcceptanceFacts = z.infer<typeof AutoAcceptanceFacts>
