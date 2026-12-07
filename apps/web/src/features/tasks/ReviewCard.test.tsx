import type { ReviewView } from '@baton/protocol'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ReviewCard } from './ReviewCard'

const review: ReviewView = {
  id: 'r1',
  taskId: 't1',
  verdict: null,
  verifyExitCode: 0,
  verifyOutput: 'all good',
  diffStat: { filesChanged: 2, insertions: 10, deletions: 3 },
  decidedAt: null,
  diffAvailable: false,
  preliminaryVerdict: null,
  preliminaryReason: null,
  preliminaryAt: null,
  decidedBy: null,
  autoDecision: null,
}

describe('ReviewCard', () => {
  it('shows verify status and reveals evidence output', () => {
    render(<ReviewCard review={review} />)

    expect(screen.getByText('退出码 0')).toBeInTheDocument()
    expect(screen.queryByText('all good')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '查看证据' }))
    expect(screen.getByText('all good')).toBeInTheDocument()
  })

  it('shows the preliminary verdict without offering its own decision buttons', () => {
    render(
      <ReviewCard
        review={{
          ...review,
          preliminaryVerdict: 'pass',
          preliminaryReason: '检查通过',
          preliminaryAt: 3,
        }}
      />,
    )
    expect(screen.getByText(/初步验收：\s*PASS/)).toBeInTheDocument()
    expect(screen.getByText('检查通过')).toBeInTheDocument()
    expect(screen.getByText(/最终通过或打回由你决定/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '通过' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '打回' })).not.toBeInTheDocument()
  })

  it('shows why me from the auto decision', () => {
    render(
      <ReviewCard
        review={{
          ...review,
          verifyExitCode: 1,
          autoDecision: {
            decision: 'human',
            gate: 'redline',
            reasons: ['verify_not_passed'],
            evaluatedAt: 1,
            policyVersion: 'v1',
            contractId: 'c1',
            contractVersion: 1,
            contractRevision: 0,
            reportHash: 'h',
          },
        }}
      />,
    )

    expect(screen.getByText(/为什么需要我/)).toBeInTheDocument()
    expect(screen.getByText(/校验未通过/)).toBeInTheDocument()
  })

  it('shows the decided status as read-only text', () => {
    const { rerender } = render(<ReviewCard review={{ ...review, verdict: 'approved' }} />)
    expect(screen.getByText('已通过验收')).toBeInTheDocument()

    rerender(<ReviewCard review={{ ...review, verdict: 'rejected' }} />)
    expect(screen.getByText('已打回')).toBeInTheDocument()
  })
})
