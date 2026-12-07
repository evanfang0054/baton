import { WaitingTime } from '../../tasks/WaitingTime'
import {
  acceptanceChip,
  buildAcceptanceResultCardModel,
  RESULT_TONE_TEXT_CLASS,
} from '../../tasks/result-card-model'
import { useCanvasActions } from '../actions'
import type { CanvasFlowNodeProps } from './NodeShell'

const cardClass =
  'nodrag flex h-full w-full flex-col rounded-lg border border-accent bg-surface p-3 text-left ' +
  'shadow-surface focus-visible:outline-2 focus-visible:outline-accent'
const linkButtonClass =
  'mt-auto self-start rounded px-1 pt-2 text-xs font-medium text-accent underline ' +
  'focus-visible:outline-2 focus-visible:outline-accent'

export function ReviewCardNode({ data }: CanvasFlowNodeProps) {
  const task = data.task
  const review = data.review
  const acceptance = data.acceptance ?? null
  const actions = useCanvasActions()
  if (!task) return null
  const model = review ? buildAcceptanceResultCardModel({ task, review, acceptance }) : null
  const statusLabel = model?.statusLabel ?? '待验收'
  const fallbackAcChip = acceptance ? acceptanceChip(acceptance) : null
  const resultLine =
    model?.resultLine ??
    (acceptance ? `AC ${acceptance.counts.pass}/${acceptance.counts.total}` : '等待验收记录同步')
  const chips = model?.chips ?? (fallbackAcChip ? [fallbackAcChip] : [])
  const riskLine = model?.riskLines[0] ?? acceptance?.topFailures[0]?.text
  const statusTone = RESULT_TONE_TEXT_CLASS[model?.statusTone ?? 'warning']

  return (
    <div
      role="button"
      tabIndex={0}
      className={cardClass}
      aria-label={`验收任务 ${task.title}`}
      onClick={() => actions.openTaskAcceptance(task.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          actions.openTaskAcceptance(task.id)
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-medium ${statusTone}`}>{statusLabel}</span>
        <span className="text-xs text-muted">
          {task.waitingSince ? <WaitingTime since={task.waitingSince} /> : null}
        </span>
      </div>
      <p className="mt-1 line-clamp-2 text-sm font-medium text-foreground">{task.title}</p>
      <p className="mt-1 line-clamp-2 text-xs text-muted">{resultLine}</p>
      <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted">
        {chips.slice(0, 2).map((chip) => (
          <span key={chip.label} className={RESULT_TONE_TEXT_CLASS[chip.tone]}>
            {chip.label}
          </span>
        ))}
      </div>
      {riskLine ? <p className="mt-1 line-clamp-1 text-xs text-warning">{riskLine}</p> : null}
      <button
        type="button"
        className={linkButtonClass}
        onClick={(event) => {
          event.stopPropagation()
          actions.openTaskAcceptance(task.id)
        }}
      >
        验收
      </button>
    </div>
  )
}
