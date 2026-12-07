import type {
  AutoAcceptanceDecision,
  AutoAcceptanceFacts,
  AutoAcceptanceGate,
  AutoAcceptanceReason,
} from '@baton/protocol'
import { VERIFY_SKIPPED } from '@baton/protocol'
import picomatch from 'picomatch'

export const AUTO_ACCEPTANCE_MAX_FILES = 20
export const AUTO_ACCEPTANCE_MAX_LINES = 800

const SENSITIVE_GLOBS = [
  '**/auth/**',
  'auth/**',
  '**/payment/**',
  'payment/**',
  '**/security/**',
  'security/**',
  '**/config/**',
  'config/**',
  '.github/**',
  '**/migrations/**',
  'migrations/**',
  '**/migration/**',
  'migration/**',
  '.baton/policy.json',
  '.baton/skills/**',
  '.baton/playbooks/**',
  '.claude/**',
  '**/CLAUDE.md',
  '**/AGENTS.md',
]

const DEPENDENCY_GLOBS = [
  'package.json',
  '**/package.json',
  'pnpm-lock.yaml',
  '**/pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '**/pnpm-workspace.yaml',
  'package-lock.json',
  '**/package-lock.json',
  'yarn.lock',
  '**/yarn.lock',
  'bun.lockb',
  '**/bun.lockb',
  'requirements.txt',
  '**/requirements.txt',
  'go.mod',
  '**/go.mod',
  'Cargo.toml',
  '**/Cargo.toml',
]

const MIGRATION_GLOBS = ['**/migrations/**', 'migrations/**', '**/migration/**', 'migration/**']

const CI_GLOBS = [
  '.github/**',
  '**/.gitlab-ci.yml',
  '**/Jenkinsfile',
  '**/azure-pipelines.yml',
  '**/.circleci/**',
]

function normalizePath(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.\//, '').toLowerCase()
}

function isEscaping(path: string): boolean {
  return path.startsWith('/') || /^[a-z]:\//.test(path) || path.split('/').includes('..')
}

function matchesAny(path: string, globs: string[]): boolean {
  return globs.some((glob) => picomatch.isMatch(path, glob.toLowerCase(), { dot: true }))
}

export function evaluateAutoAcceptance(
  facts: AutoAcceptanceFacts,
  now: number,
): AutoAcceptanceDecision {
  const reasons: AutoAcceptanceReason[] = []
  let gate: AutoAcceptanceGate | null = null

  const add = (value: AutoAcceptanceGate, reason: AutoAcceptanceReason) => {
    reasons.push(reason)
    gate ??= value
  }

  // 门 1：程序预过滤。开关、信任与历史人审先于任何模型/事实判断。
  if (!facts.policy.enabled) add('prefilter', 'auto_acceptance_off')
  if (!facts.workspaceTrusted) add('prefilter', 'workspace_untrusted')
  if (!facts.policy.autopilotEnabled) add('prefilter', 'autopilot_off')
  if (facts.killSwitch) add('prefilter', 'kill_switch')
  if (facts.task.status !== 'review') add('prefilter', 'not_review')
  if (facts.task.isVerifierTask) add('prefilter', 'verifier_task')
  if (facts.task.deliveryId) add('prefilter', 'delivery_task')
  if (facts.task.hasPriorHumanDecision) add('prefilter', 'prior_human_decision')
  if (!facts.task.hasWorktree) add('prefilter', 'worktree_missing')

  // 门 2：验收员事实。
  if (facts.verifier.runStatus !== 'complete') add('verifier', 'verifier_incomplete')
  if (facts.verifier.verdict !== 'pass') add('verifier', 'verifier_not_pass')
  const acceptance = facts.acceptance
  if (!acceptance || acceptance.total < 1 || acceptance.total > 8) {
    add('verifier', 'acceptance_missing')
  } else if (acceptance.fail > 0 || acceptance.pending > 0) {
    add('verifier', 'acceptance_not_all_pass')
  }
  if (facts.artifactsMissing.length > 0) add('verifier', 'artifact_missing')

  // 门 3：程序复核，只能否决。
  if (facts.review.verifyExitCode === VERIFY_SKIPPED) {
    add('redline', 'verification_skipped')
  } else if (facts.review.verifyExitCode !== 0) {
    add('redline', 'verify_not_passed')
  }

  if (facts.annotations.openTaskCount > 0 || facts.annotations.openDeliveryCount > 0) {
    add('redline', 'open_annotations')
  }

  if (
    !facts.diff.available ||
    facts.diff.files.length < facts.diff.filesChanged ||
    (facts.diff.filesChanged > 0 && facts.diff.files.length === 0)
  ) {
    add('redline', 'diff_unavailable')
  } else {
    if (facts.diff.filesChanged > AUTO_ACCEPTANCE_MAX_FILES) add('redline', 'diff_too_large')
    if (facts.diff.insertions + facts.diff.deletions > AUTO_ACCEPTANCE_MAX_LINES) {
      add('redline', 'diff_too_large')
    }

    const checkPath = (rawPath: string) => {
      const path = normalizePath(rawPath)
      if (isEscaping(path)) {
        add('redline', 'sensitive_path')
        return
      }
      if (matchesAny(path, SENSITIVE_GLOBS)) add('redline', 'sensitive_path')
      if (matchesAny(path, DEPENDENCY_GLOBS)) add('redline', 'dependency_change')
      if (matchesAny(path, MIGRATION_GLOBS)) add('redline', 'migration_change')
      if (matchesAny(path, CI_GLOBS)) add('redline', 'ci_change')
    }

    for (const file of facts.diff.files) {
      checkPath(file.path)
      // rename/copy 的旧路径同样要过红线，否则 auth/ 改名出去即可绕过。
      if (file.oldPath) checkPath(file.oldPath)
    }
  }

  const uniqueReasons = [...new Set(reasons)]

  return {
    decision: uniqueReasons.length === 0 ? 'auto_approve' : 'human',
    gate,
    reasons: uniqueReasons,
    evaluatedAt: now,
    policyVersion: facts.policy.policyVersion,
    contractId: acceptance?.contractId ?? null,
    contractVersion: acceptance?.contractVersion ?? null,
    contractRevision: acceptance?.contractRevision ?? null,
    reportHash: acceptance?.reportHash ?? null,
  }
}
