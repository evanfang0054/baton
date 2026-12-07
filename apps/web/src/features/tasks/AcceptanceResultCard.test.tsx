import type { ReviewView, TaskAcceptanceSummary } from '@baton/protocol'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommandProvider } from '../../lib/command-context'
import { useAppStore } from '../../stores/app'
import { AcceptanceResultCard } from './AcceptanceResultCard'

afterEach(() => useAppStore.setState({ selectedNodeIds: [], contextNodeIds: [] }))

function review(overrides: Partial<ReviewView> = {}): ReviewView {
  return {
    id: 'r1',
    taskId: 't1',
    verdict: null,
    verifyExitCode: 0,
    verifyOutput: 'ok',
    diffStat: { filesChanged: 1, insertions: 1, deletions: 0 },
    decidedAt: null,
    preliminaryVerdict: 'pass',
    preliminaryReason: 'VERDICT: PASS',
    preliminaryAt: 1,
    decidedBy: null,
    autoDecision: {
      decision: 'human',
      gate: 'prefilter',
      reasons: ['auto_acceptance_off'],
      evaluatedAt: 1,
      policyVersion: 'v1',
      contractId: 'c1',
      contractVersion: 1,
      contractRevision: 0,
      reportHash: 'h1',
    },
    diffAvailable: true,
    ...overrides,
  }
}

function acceptance(overrides: Partial<TaskAcceptanceSummary> = {}): TaskAcceptanceSummary {
  return {
    contractId: 'c1',
    version: 1,
    revision: 0,
    status: 'draft',
    counts: { total: 4, pass: 4, fail: 0, pending: 0, waived: 0 },
    verdict: 'pass',
    topFailures: [],
    ...overrides,
  }
}

function renderCard(options: {
  review?: ReviewView
  acceptance?: TaskAcceptanceSummary | null
  onOpenDetails?: () => void
}) {
  const send = vi.fn().mockResolvedValue(undefined)
  render(
    <CommandProvider send={send}>
      <AcceptanceResultCard
        task={{ id: 't1', title: '修复登录页', status: 'review' }}
        review={options.review ?? review()}
        acceptance={options.acceptance ?? acceptance()}
        onDone={vi.fn()}
        {...(options.onOpenDetails ? { onOpenDetails: options.onOpenDetails } : {})}
      />
    </CommandProvider>,
  )
  return send
}

describe('AcceptanceResultCard', () => {
  it('approves with a single click when no redline is present', async () => {
    const send = renderCard({})
    expect(screen.getByText('校验通过 · 验收项 4/4 通过')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '通过' }))
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith({
        type: 'review.decide',
        payload: { reviewId: 'r1', decision: 'approve' },
      }),
    )
  })

  it('requires an inline confirmation for sensitive paths', async () => {
    const send = renderCard({
      review: review({
        autoDecision: {
          decision: 'human',
          gate: 'redline',
          reasons: ['sensitive_path'],
          evaluatedAt: 1,
          policyVersion: 'v1',
          contractId: 'c1',
          contractVersion: 1,
          contractRevision: 0,
          reportHash: 'h1',
        },
      }),
    })
    fireEvent.click(screen.getByRole('button', { name: '通过' }))
    expect(screen.getByText('改动命中敏感路径，仍要通过吗？')).toBeInTheDocument()
    const reason = screen.getByLabelText('通过理由') as HTMLTextAreaElement
    expect(reason.value).toContain('改动命中敏感路径')
    fireEvent.click(screen.getByRole('button', { name: '确认通过' }))
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith({
        type: 'review.decide',
        payload: {
          reviewId: 'r1',
          decision: 'approve',
          overrideReason: expect.stringContaining('改动命中敏感路径'),
        },
      }),
    )
  })

  it('sends reject with feedback and optional context', async () => {
    useAppStore.setState({ contextNodeIds: ['n1'] })
    const send = renderCard({})
    fireEvent.click(screen.getByRole('button', { name: '打回' }))
    fireEvent.change(screen.getByLabelText('打回反馈'), { target: { value: '缺少测试' } })
    fireEvent.click(screen.getByLabelText('附带当前选中的 1 个节点'))
    fireEvent.click(screen.getByRole('button', { name: '确认打回' }))
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith({
        type: 'review.decide',
        payload: {
          reviewId: 'r1',
          decision: 'reject',
          feedback: '缺少测试',
          contextNodeIds: ['n1'],
        },
      }),
    )
  })

  it('keeps approve available while the verifier is still running', () => {
    renderCard({
      review: review({ autoDecision: null, preliminaryVerdict: null }),
    })
    expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument()
    expect(screen.getAllByText(/验收员初步验收进行中/).length).toBeGreaterThan(0)
  })

  it('opens details from the card', () => {
    const onOpenDetails = vi.fn()
    renderCard({ onOpenDetails })
    fireEvent.click(screen.getByRole('button', { name: '详情' }))
    expect(onOpenDetails).toHaveBeenCalled()
  })
})
