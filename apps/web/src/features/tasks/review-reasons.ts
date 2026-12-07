import {
  VERIFY_SKIPPED,
  type AutoAcceptanceReason,
  type ReviewView,
  type TaskAcceptanceSummary,
} from '@baton/protocol'

export const REASON_LABELS: Record<AutoAcceptanceReason, string> = {
  auto_acceptance_off: '自动验收未开启',
  workspace_untrusted: '工作区未信任',
  autopilot_off: '自动驾驶未开启',
  kill_switch: '全局暂停已开启',
  not_review: '任务不在待验收',
  verifier_task: '这是验收员任务',
  delivery_task: '交付任务不代签',
  prior_human_decision: '此前已有人审或重开',
  worktree_missing: 'worktree 路径缺失',
  verifier_incomplete: '验收员未完成',
  acceptance_missing: '缺少验收项',
  acceptance_not_all_pass: '验收项未全过',
  verifier_not_pass: '验收员未通过',
  verify_not_passed: '校验未通过',
  verification_skipped: '未执行自动校验',
  artifact_missing: '缺少必需产物',
  open_annotations: '有未处理标注',
  diff_unavailable: '改动证据不可用',
  diff_too_large: '改动过大',
  sensitive_path: '改动命中敏感路径',
  dependency_change: '改动包含依赖清单',
  migration_change: '改动包含迁移',
  ci_change: '改动包含 CI 配置',
  facts_unavailable: '验收事实不可用',
  evaluation_error: '自动验收评估失败',
}

export const REASONS_REQUIRING_CONFIRM = new Set<AutoAcceptanceReason>([
  'prior_human_decision',
  'worktree_missing',
  'verifier_incomplete',
  'verifier_not_pass',
  'verify_not_passed',
  'verification_skipped',
  'acceptance_missing',
  'acceptance_not_all_pass',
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

const PREFILL_REASON_CODES = new Set<AutoAcceptanceReason>([
  'prior_human_decision',
  'sensitive_path',
  'dependency_change',
  'migration_change',
  'ci_change',
  'artifact_missing',
  'open_annotations',
  'diff_unavailable',
  'diff_too_large',
])

export function whyMeText(decision: ReviewView['autoDecision']): string {
  if (!decision) return '验收员初步验收进行中；你仍可先查看证据。'
  if (decision.decision === 'auto_approve') return '自动验收条件已满足，等待系统处理。'
  const labels = [...new Set(decision.reasons.map((reason) => REASON_LABELS[reason]))]
  if (labels.length === 0) return '需要你最终确认。'
  if (labels.length <= 5) return labels.join('；')
  return `${labels.slice(0, 5).join('；')}；另有 ${labels.length - 5} 项`
}

export function overridePromptFor(
  acceptance: Pick<TaskAcceptanceSummary, 'counts'> | null,
  decision: ReviewView['autoDecision'] = null,
): string {
  if (acceptance && acceptance.counts.total === 0) return '还没有验收项，仍要直接通过吗？'
  if (acceptance && acceptance.counts.fail > 0) return '仍有验收项未通过，仍要通过吗？'
  if (acceptance && acceptance.counts.pending > 0) return '还有验收项待验证，仍要通过吗？'
  const redlines = [
    ...new Set(
      (decision?.reasons ?? [])
        .filter((reason) => PREFILL_REASON_CODES.has(reason))
        .map((reason) => REASON_LABELS[reason]),
    ),
  ].slice(0, 2)
  if (redlines.length > 0) return `${redlines.join('；')}，仍要通过吗？`
  return '校验未通过，仍要通过吗？'
}

export function overrideReasonPrefill(
  review: Pick<ReviewView, 'verifyExitCode'>,
  acceptance: Pick<TaskAcceptanceSummary, 'counts'> | null,
  decision: ReviewView['autoDecision'],
): string {
  const parts: string[] = []
  if (review.verifyExitCode === VERIFY_SKIPPED) parts.push('自动校验未执行')
  else if (review.verifyExitCode !== 0) parts.push(`校验未通过（exit ${review.verifyExitCode}）`)
  if (!acceptance || acceptance.counts.total === 0) {
    parts.push('没有验收项')
  } else {
    if (acceptance.counts.fail > 0) parts.push(`AC ${acceptance.counts.fail} 项未过`)
    if (acceptance.counts.pending > 0) parts.push(`AC ${acceptance.counts.pending} 项待验`)
  }
  if (decision?.reasons.includes('verifier_not_pass')) parts.push('验收员未通过')
  for (const reason of decision?.reasons ?? []) {
    if (!PREFILL_REASON_CODES.has(reason)) continue
    const label = REASON_LABELS[reason]
    if (!parts.includes(label)) parts.push(label)
    if (parts.length >= 3) break
  }
  return `人确认：${parts.length > 0 ? parts.join('；') : '已检查证据'}，仍要通过。`
}
