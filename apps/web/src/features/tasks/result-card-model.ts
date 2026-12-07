import {
  VERIFY_SKIPPED,
  type ReviewView,
  type Task,
  type TaskAcceptanceSummary,
} from '@baton/protocol'
import { needsAcceptanceOverride } from './acceptance-gate'
import {
  overridePromptFor,
  overrideReasonPrefill,
  REASON_LABELS,
  REASONS_REQUIRING_CONFIRM,
  whyMeText,
} from './review-reasons'

export type ResultChipTone = 'success' | 'danger' | 'warning' | 'neutral'

export const RESULT_TONE_TEXT_CLASS: Record<ResultChipTone, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  neutral: 'text-muted',
}

export type ReviewOutcome = 'auto_approved' | 'approved' | 'rejected' | 'pending'

export function reviewOutcome(review: Pick<ReviewView, 'verdict' | 'autoDecision'>): ReviewOutcome {
  if (review.verdict === 'approved') {
    return review.autoDecision?.decision === 'auto_approve' ? 'auto_approved' : 'approved'
  }
  if (review.verdict === 'rejected') return 'rejected'
  return 'pending'
}

export interface ResultCardChip {
  label: string
  tone: ResultChipTone
}

export interface AcceptanceResultCardModel {
  title: string
  statusLabel: string
  statusTone: ResultChipTone
  whyMe: string
  resultLine: string
  chips: ResultCardChip[]
  riskLines: string[]
  canDecide: boolean
  evaluating: boolean
  needsOverride: boolean
  overridePrompt: string
  overrideReasonPrefill: string
}

const RISK_REASONS = new Set([
  'artifact_missing',
  'open_annotations',
  'diff_unavailable',
  'diff_too_large',
  'sensitive_path',
  'dependency_change',
  'migration_change',
  'ci_change',
])

function verificationChip(review: ReviewView): ResultCardChip {
  if (review.verifyExitCode === VERIFY_SKIPPED) {
    return { label: '未执行校验', tone: 'warning' }
  }
  if (review.verifyExitCode === 0) return { label: '校验 exit 0', tone: 'success' }
  return { label: `校验 exit ${review.verifyExitCode}`, tone: 'danger' }
}

export function acceptanceChip(acceptance: TaskAcceptanceSummary | null): ResultCardChip {
  if (!acceptance || acceptance.counts.total === 0) {
    return { label: '无验收项', tone: 'warning' }
  }
  const { pass, total, fail, pending } = acceptance.counts
  if (fail > 0) return { label: `AC ${pass}/${total} · ${fail} 未过`, tone: 'danger' }
  if (pending > 0) return { label: `AC ${pass}/${total} · ${pending} 待验`, tone: 'warning' }
  return { label: `AC ${pass}/${total}`, tone: 'success' }
}

function diffChip(review: ReviewView): ResultCardChip {
  if (!review.diffAvailable) return { label: '改动不可用', tone: 'warning' }
  const { filesChanged, insertions, deletions } = review.diffStat
  return { label: `${filesChanged} 文件 +${insertions}/-${deletions}`, tone: 'neutral' }
}

function resultLineFor(
  task: Pick<Task, 'status'>,
  review: ReviewView,
  acceptance: TaskAcceptanceSummary | null,
): string {
  if (review.verdict === 'approved') return '验收已通过'
  if (review.verdict === 'rejected') return '验收已打回'
  if (review.verifyExitCode === VERIFY_SKIPPED) return '未执行自动校验，需要你判断'
  if (review.verifyExitCode !== 0) return `校验未通过（exit ${review.verifyExitCode}）`
  if (!acceptance) return '校验通过 · 等待验收项'
  if (acceptance.counts.total === 0) return '验收项未生成，需要你判断'
  if (acceptance.counts.fail > 0) {
    return `AC ${acceptance.counts.pass}/${acceptance.counts.total} · ${acceptance.counts.fail} 项未过`
  }
  if (acceptance.counts.pending > 0) {
    return `AC ${acceptance.counts.pass}/${acceptance.counts.total} · ${acceptance.counts.pending} 项待验`
  }
  if (review.preliminaryVerdict === 'fail') return '验收员未通过，需要你判断'
  if (review.preliminaryVerdict === null || review.preliminaryVerdict === 'unknown') {
    if (task.status === 'review') return '验收员初步验收进行中'
  }
  return `校验通过 · 验收项 ${acceptance.counts.pass}/${acceptance.counts.total} 通过`
}

function whyMeFor(review: ReviewView): string {
  if (review.verdict === 'approved') return '验收已通过'
  if (review.verdict === 'rejected') return '验收已打回'
  if (!review.autoDecision && review.preliminaryVerdict !== null) {
    return '验收员已给出初步结论，等待你确认。'
  }
  return whyMeText(review.autoDecision)
}

function riskLinesFor(
  review: ReviewView,
  acceptance: TaskAcceptanceSummary | null,
  whyMe: string,
): string[] {
  const lines: string[] = []
  const failure = acceptance?.topFailures[0]
  if (failure) lines.push(`未过项：${failure.text}`)
  const reasons = review.autoDecision?.reasons ?? []
  for (const reason of reasons) {
    if (!RISK_REASONS.has(reason)) continue
    const label = REASON_LABELS[reason]
    if (whyMe.includes(label)) continue
    if (lines.some((line) => line.includes(label))) continue
    lines.push(label)
    if (lines.length >= 2) break
  }
  return lines.slice(0, 2)
}

export function buildAcceptanceResultCardModel(input: {
  task: Pick<Task, 'title' | 'status'>
  review: ReviewView
  acceptance: TaskAcceptanceSummary | null
}): AcceptanceResultCardModel {
  const { task, review, acceptance } = input
  const outcome = reviewOutcome(review)
  const statusLabel = {
    auto_approved: '自动通过',
    approved: '已通过',
    rejected: '已打回',
    pending: task.status === 'review' ? '待你验收' : '验收中',
  }[outcome]
  const statusTone = (
    {
      auto_approved: 'success',
      approved: 'success',
      rejected: 'danger',
      pending: 'warning',
    } satisfies Record<ReviewOutcome, ResultChipTone>
  )[outcome]
  const evaluating =
    review.verdict === null && review.autoDecision === null && review.preliminaryVerdict === null
  // 旧 review 可能没有 autoDecision/preliminary；不能因此堵住人的唯一出口。
  const canDecide = task.status === 'review' && review.verdict === null
  const needsOverride =
    needsAcceptanceOverride(review, acceptance) ||
    (review.autoDecision?.reasons.some((reason) => REASONS_REQUIRING_CONFIRM.has(reason)) ?? false)

  const whyMe = whyMeFor(review)
  return {
    title: task.title,
    statusLabel,
    statusTone,
    whyMe,
    resultLine: resultLineFor(task, review, acceptance),
    chips: [verificationChip(review), acceptanceChip(acceptance), diffChip(review)],
    riskLines: riskLinesFor(review, acceptance, whyMe),
    canDecide,
    evaluating,
    needsOverride,
    overridePrompt: overridePromptFor(acceptance, review.autoDecision),
    overrideReasonPrefill: overrideReasonPrefill(review, acceptance, review.autoDecision),
  }
}
