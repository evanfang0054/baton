import type { AttentionItem, DigestAutoAcceptedRef } from '@baton/protocol'
import { Button } from '@heroui/react/button'
import { useState } from 'react'
import { WaitingTime } from '../tasks/WaitingTime'

const MAX_VISIBLE = 5

export function SupervisorDigestActions({
  items,
  autoAccepted = [],
  autoAcceptedTotal,
  actionsEnabled = true,
  onOpenTask,
  onApplyProposal,
  onReopenTask,
}: {
  items: AttentionItem[]
  autoAccepted?: DigestAutoAcceptedRef[]
  autoAcceptedTotal?: number
  actionsEnabled?: boolean
  onOpenTask?: (taskId: string) => void
  onApplyProposal?: (proposalId: string) => Promise<boolean> | boolean | void
  onReopenTask?: (taskId: string) => Promise<void> | void
}) {
  const [applied, setApplied] = useState<Set<string>>(() => new Set())
  const [revoked, setRevoked] = useState<Set<string>>(() => new Set())
  const [revokeError, setRevokeError] = useState<string | null>(null)
  if (items.length === 0 && autoAccepted.length === 0) return null
  const visible = items.slice(0, MAX_VISIBLE)
  const hidden = items.length - visible.length

  const apply = async (proposalId: string) => {
    const result = await onApplyProposal?.(proposalId)
    if (result === false) return
    setApplied((previous) => new Set(previous).add(proposalId))
  }

  const revoke = async (taskId: string) => {
    setRevokeError(null)
    try {
      await onReopenTask?.(taskId)
      setRevoked((previous) => new Set(previous).add(taskId))
    } catch {
      setRevokeError('撤回失败，任务状态未变更，请重试。')
    }
  }

  return (
    <>
      {items.length > 0 ? (
        <section
          aria-label={actionsEnabled ? '需要你决定' : '历史汇报中的待决策项'}
          className="flex flex-col gap-1 rounded-lg border border-separator bg-default/30 p-2"
        >
          {visible.map((item) => {
            const action = item.action
            return (
              <div key={item.taskId} className="flex flex-col gap-1 rounded-md px-1 py-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-foreground">{item.title}</span>
                  {item.waitingSince !== null ? <WaitingTime since={item.waitingSince} /> : null}
                </div>
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-xs text-muted">{item.reason}</p>
                  {!actionsEnabled ? null : action.type === 'apply_proposal' ? (
                    applied.has(action.proposalId) ? (
                      <span className="shrink-0 text-xs text-muted">已应用</span>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onPress={() => void apply(action.proposalId)}
                      >
                        应用建议
                      </Button>
                    )
                  ) : (
                    <Button variant="tertiary" size="sm" onPress={() => onOpenTask?.(item.taskId)}>
                      {action.type === 'open_review' ? '去验收' : '打开任务'}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          {hidden > 0 ? (
            <p className="px-1 text-xs text-muted">其余 {hidden} 件到任务详情处理。</p>
          ) : null}
        </section>
      ) : null}
      {autoAccepted.length > 0 ? (
        <section
          aria-label="自动通过记录"
          className="flex flex-col gap-1 rounded-lg border border-separator bg-default/30 p-2"
        >
          <p className="px-1 text-xs text-muted">
            本轮自动通过 {autoAcceptedTotal ?? autoAccepted.length} 件，可随时撤回。
          </p>
          {revokeError ? (
            <p role="alert" className="px-1 text-xs text-danger">
              {revokeError}
            </p>
          ) : null}
          {autoAccepted.map((item) => {
            const reopened = item.taskStatus !== undefined && item.taskStatus !== 'done'
            const done = revoked.has(item.taskId) || reopened
            return (
              <div key={item.reviewId} className="flex flex-col gap-1 rounded-md px-1 py-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-foreground">{item.title}</span>
                  {!actionsEnabled ? null : (
                    <Button
                      variant="tertiary"
                      size="sm"
                      isDisabled={done}
                      onPress={() => void revoke(item.taskId)}
                    >
                      {done ? '已撤回' : '撤回'}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted">{item.reasonSummary}</p>
              </div>
            )
          })}
        </section>
      ) : null}
    </>
  )
}
