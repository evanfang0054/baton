import type { Node, ReviewView, Task, TaskAcceptanceSummary } from '@baton/protocol'
import { Button } from '@heroui/react/button'
import { TextArea } from '@heroui/react/textarea'
import { useEffect, useState } from 'react'
import { useAppStore } from '../../stores/app'
import { nodeTitle } from '../canvas/node-title'
import { buildAcceptanceResultCardModel, type ResultChipTone } from './result-card-model'
import { useCommandAction } from './useCommandAction'

const CONTEXT_TYPES = new Set<Node['type']>(['text', 'file', 'image', 'group', 'drawing'])

const toneClass: Record<ResultChipTone, string> = {
  success: 'border-success/30 bg-success/10 text-success',
  warning: 'border-warning/30 bg-warning/10 text-warning',
  danger: 'border-danger/30 bg-danger/10 text-danger',
  neutral: 'border-separator bg-surface-secondary text-muted',
}

const statusBadgeClass =
  'inline-flex shrink-0 items-center self-start rounded-full border px-2.5 py-1 text-xs font-medium'
const chipClass = 'inline-flex items-center rounded-full border px-2.5 py-1 text-xs'
const riskBoxClass =
  'flex flex-col gap-1 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs ' +
  'text-warning'

export function AcceptanceResultCard({
  task,
  review,
  acceptance,
  contextNodes,
  onDone,
  onOpenDetails,
  onClose,
  detailsOpen = false,
  compact = false,
  showTitle = true,
}: {
  task: Pick<Task, 'id' | 'title' | 'status'>
  review: ReviewView
  acceptance: TaskAcceptanceSummary | null
  contextNodes?: Node[]
  onDone: () => Promise<void> | void
  onOpenDetails?: () => void
  onClose?: () => void
  detailsOpen?: boolean
  compact?: boolean
  showTitle?: boolean
}) {
  const model = buildAcceptanceResultCardModel({ task, review, acceptance })
  const action = useCommandAction(onDone)
  const contextNodeIds = useAppStore((state) => state.contextNodeIds)
  const attachable = (
    contextNodes
      ? contextNodes
          .filter((node) => CONTEXT_TYPES.has(node.type))
          .map((node) => ({ id: node.id, label: nodeTitle(node) }))
      : contextNodeIds.map((id) => ({ id, label: id }))
  ).slice(0, 40)
  const [confirmingApprove, setConfirmingApprove] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [attachContext, setAttachContext] = useState(false)
  const withContext = attachContext && attachable.length > 0
  const overrideReasonMissing =
    model.needsOverride && confirmingApprove && overrideReason.trim().length === 0
  const missingArtifacts =
    action.errorCode === 'artifact_missing' &&
    Array.isArray((action.errorDetails as { missing?: unknown } | null)?.missing)
      ? ((action.errorDetails as { missing: unknown[] }).missing.filter(
          (item): item is string => typeof item === 'string',
        ) as string[])
      : []
  const artifactBlocked = missingArtifacts.length > 0

  useEffect(() => {
    if (!confirmingApprove) return
    setOverrideReason((current) =>
      current.trim().length > 0 ? current : model.overrideReasonPrefill,
    )
  }, [confirmingApprove, model.overrideReasonPrefill])

  useEffect(() => {
    if (attachable.length === 0) setAttachContext(false)
  }, [attachable.length])

  const approve = () => {
    void action.run({
      type: 'review.decide',
      payload: {
        reviewId: review.id,
        decision: 'approve',
        ...(overrideReason.trim() ? { overrideReason: overrideReason.trim() } : {}),
      },
    })
  }

  const reject = () => {
    void action.run({
      type: 'review.decide',
      payload: {
        reviewId: review.id,
        decision: 'reject',
        ...(feedback.trim() ? { feedback: feedback.trim() } : {}),
        ...(withContext ? { contextNodeIds: attachable.map((node) => node.id) } : {}),
      },
    })
  }

  return (
    <section
      aria-label={`验收成果 ${model.title}`}
      className={`flex flex-col gap-3 rounded-lg border border-accent bg-surface p-4 ${
        compact ? '' : 'shadow-surface'
      }`}
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <span className={`${statusBadgeClass} ${toneClass[model.statusTone]}`}>
          {model.statusLabel}
        </span>
        <p className="min-w-0 text-left text-xs text-muted sm:text-right">
          为什么需要我：<span className="text-foreground">{model.whyMe}</span>
        </p>
      </div>

      <div>
        {showTitle ? (
          <h2 className="line-clamp-2 text-base font-semibold text-foreground">{model.title}</h2>
        ) : null}
        <p className={`text-sm text-muted ${showTitle ? 'mt-1' : ''}`}>{model.resultLine}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {model.chips.map((chip) => (
          <span key={chip.label} className={`${chipClass} ${toneClass[chip.tone]}`}>
            {chip.label}
          </span>
        ))}
      </div>

      {model.riskLines.length > 0 ? (
        <div className={riskBoxClass}>
          {model.riskLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : null}

      {action.error ? (
        artifactBlocked ? (
          <div role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3">
            <p className="text-sm font-medium text-warning">
              缺少必需产物：{missingArtifacts.join('、')}
            </p>
            <p className="mt-1 text-xs text-muted">
              必需产物未写入需求目录，不能通过验收。请打回任务重新执行。
            </p>
            <div className="mt-2 flex justify-end">
              <Button
                variant="secondary"
                onPress={() => {
                  setConfirmingApprove(false)
                  setRejecting(true)
                  setFeedback(
                    `缺少必需产物：${missingArtifacts.join('、')}，请重新执行并写入需求目录。`,
                  )
                }}
              >
                去打回
              </Button>
            </div>
          </div>
        ) : (
          <p role="alert" className="text-sm text-danger">
            {action.error}
          </p>
        )
      ) : null}

      {model.canDecide ? (
        confirmingApprove ? (
          <div className="flex flex-col gap-2 border-t border-separator pt-3">
            <p className="text-xs text-warning">{model.overridePrompt}</p>
            <TextArea
              aria-label="通过理由"
              placeholder="必填：说明为什么仍然通过"
              value={overrideReason}
              onChange={(event) => setOverrideReason(event.target.value)}
              autoFocus
              fullWidth
            />
            {overrideReasonMissing ? (
              <p className="text-xs text-warning">通过前请填写通过理由。</p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onPress={() => setConfirmingApprove(false)}>
                取消
              </Button>
              <Button
                variant="primary"
                isDisabled={action.pending || overrideReasonMissing || artifactBlocked}
                onPress={approve}
              >
                确认通过
              </Button>
            </div>
          </div>
        ) : rejecting ? (
          <div className="flex flex-col gap-2 border-t border-separator pt-3">
            <TextArea
              aria-label="打回反馈"
              placeholder="说明需要修改的内容"
              value={feedback}
              onChange={(event) => setFeedback(event.target.value)}
              autoFocus
              fullWidth
            />
            {attachable.length > 0 ? (
              <label className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  aria-label={`附带当前选中的 ${attachable.length} 个节点`}
                  checked={attachContext}
                  onChange={(event) => setAttachContext(event.target.checked)}
                />
                附带当前选中的 {attachable.length} 个节点
              </label>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="tertiary" onPress={() => setRejecting(false)}>
                返回
              </Button>
              <Button
                variant="danger"
                isDisabled={(!feedback.trim() && !withContext) || action.pending}
                onPress={reject}
              >
                确认打回
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-3">
            <Button
              variant={model.evaluating ? 'secondary' : 'primary'}
              isDisabled={action.pending}
              onPress={() => {
                if (model.needsOverride) {
                  setConfirmingApprove(true)
                  return
                }
                approve()
              }}
            >
              通过
            </Button>
            <Button
              variant="secondary"
              isDisabled={action.pending}
              onPress={() => {
                setConfirmingApprove(false)
                setRejecting(true)
              }}
            >
              打回
            </Button>
            <span className="flex-1" />
            {onOpenDetails ? (
              <Button variant="tertiary" onPress={onOpenDetails}>
                {detailsOpen ? '收起详情' : '详情'}
              </Button>
            ) : null}
          </div>
        )
      ) : (
        <div className="flex items-center justify-between gap-2 border-t border-separator pt-3">
          <p className="text-xs text-muted">
            {model.statusLabel === '待你验收'
              ? '验收员初步验收进行中，暂不提供通过。'
              : '本轮验收已有结论。'}
          </p>
          {onClose ? (
            <Button variant="tertiary" onPress={onClose}>
              关闭
            </Button>
          ) : null}
        </div>
      )}
    </section>
  )
}
