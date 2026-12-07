import type { TaskAcceptanceResponse, TaskAcceptanceSummary } from '@baton/protocol'

export function toAcceptanceSummary(
  acceptance: TaskAcceptanceResponse | null,
): TaskAcceptanceSummary | null {
  if (!acceptance) return null
  return {
    contractId: acceptance.contract.id,
    version: acceptance.contract.version,
    revision: acceptance.contract.revision,
    status: acceptance.contract.status,
    counts: acceptance.report.acceptance.counts,
    verdict: acceptance.report.acceptance.verdict,
    topFailures: acceptance.items
      .filter((item) => item.status === 'fail' || item.status === 'pending')
      .slice(0, 1)
      .map((item) => ({ text: item.text, evidence: item.evidence })),
  }
}
