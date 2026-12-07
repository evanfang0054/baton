import { VERIFY_SKIPPED, type ReviewView, type TaskAcceptanceSummary } from '@baton/protocol'
import { Button } from '@heroui/react/button'
import { Chip } from '@heroui/react/chip'
import { useState } from 'react'
import { whyMeText } from './review-reasons'
import { DiffViewer } from './DiffViewer'
import { verifyOutputClass } from './styles'

/**
 * 任务详情里的只读验收证据。验收决策只在 AcceptanceResultCard 提供，
 * 避免两套 approve/reject 状态机随协议字段漂移。
 */
export function ReviewCard({
  review,
  acceptance = null,
}: {
  review: ReviewView
  acceptance?: TaskAcceptanceSummary | null
}) {
  const [showDiff, setShowDiff] = useState(false)
  const [showEvidence, setShowEvidence] = useState(false)
  const verifySkipped = review.verifyExitCode === VERIFY_SKIPPED

  return (
    <section className="shrink-0 rounded-lg border border-accent bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">验收</h3>
          <p className="mt-0.5 text-xs text-muted">
            为什么需要我：{whyMeText(review.autoDecision)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Chip
            size="sm"
            variant="soft"
            color={verifySkipped ? 'warning' : review.verifyExitCode === 0 ? 'success' : 'danger'}
          >
            {verifySkipped ? '未执行自动校验' : `退出码 ${review.verifyExitCode}`}
          </Chip>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
        <span title="仅统计 Git 已跟踪文件；非 git 项目或未跟踪文件不计入">
          Git 文件 {review.diffStat.filesChanged}
        </span>
        <span className="text-success">+{review.diffStat.insertions}</span>
        <span className="text-danger">-{review.diffStat.deletions}</span>
        <Button size="sm" variant="tertiary" onPress={() => setShowEvidence((value) => !value)}>
          {showEvidence ? '收起证据' : '查看证据'}
        </Button>
      </div>
      {showEvidence ? (
        <div className="mt-2 flex flex-col gap-2">
          {review.diffAvailable ? (
            <Button size="sm" variant="tertiary" onPress={() => setShowDiff(true)}>
              查看改动
            </Button>
          ) : null}
          {review.verifyOutput ? (
            <pre className={verifyOutputClass}>{review.verifyOutput}</pre>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        {acceptance ? (
          <span className={acceptance.counts.fail > 0 ? 'text-danger' : 'text-muted'}>
            AC {acceptance.counts.pass}/{acceptance.counts.total} · 未过 {acceptance.counts.fail} ·
            待验 {acceptance.counts.pending}
          </span>
        ) : (
          <span className="text-warning">初步验收未完成</span>
        )}
        {acceptance?.topFailures[0] ? (
          <span className="text-danger">未过项：{acceptance.topFailures[0].text}</span>
        ) : null}
      </div>

      <section className="mt-3 rounded border border-separator bg-background p-2">
        <p className="text-xs font-medium text-foreground">
          初步验收：
          {review.preliminaryVerdict === 'pass'
            ? 'PASS'
            : review.preliminaryVerdict === 'fail'
              ? 'FAIL'
              : '进行中/未完成'}
        </p>
        {review.preliminaryReason ? (
          <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{review.preliminaryReason}</p>
        ) : null}
        <p className="mt-1 text-xs text-muted">这是验收员的初步建议，最终通过或打回由你决定。</p>
      </section>

      {review.verdict !== null ? (
        <p className="mt-3 text-sm text-muted">
          {review.verdict === 'approved' ? '已通过验收' : '已打回'}
        </p>
      ) : null}

      {showDiff ? <DiffViewer reviewId={review.id} onClose={() => setShowDiff(false)} /> : null}
    </section>
  )
}
