import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, getTask, getTaskAcceptance } from '../../lib/api'
import { invalidateTaskQueries, queryKeys } from '../../lib/query'
import { Overlay } from '../overlays/Overlay'
import { AcceptanceResultCard } from '../tasks/AcceptanceResultCard'
import { toAcceptanceSummary } from '../tasks/acceptance-summary'

export function AcceptanceResultOverlay({
  taskId,
  onClose,
  onOpenDetails,
}: {
  taskId: string
  onClose: () => void
  onOpenDetails: () => void
}) {
  const queryClient = useQueryClient()
  const detail = useQuery({
    queryKey: queryKeys.task(taskId),
    queryFn: () => getTask(taskId),
  })
  const acceptance = useQuery({
    queryKey: queryKeys.taskAcceptance(taskId),
    queryFn: async () => {
      try {
        return await getTaskAcceptance(taskId)
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    },
    enabled: Boolean(detail.data),
  })
  const onDone = async () => {
    await invalidateTaskQueries(queryClient, taskId, detail.data?.task.workspaceId)
    onClose()
  }

  return (
    <Overlay title="验收" onClose={onClose} width="min(600px, 94vw)">
      {detail.isLoading ? (
        <p className="text-sm text-muted">加载中…</p>
      ) : detail.isError ? (
        <p className="text-sm text-danger">任务加载失败</p>
      ) : detail.data?.review ? (
        <AcceptanceResultCard
          task={detail.data.task}
          review={detail.data.review}
          acceptance={toAcceptanceSummary(acceptance.data ?? null)}
          onDone={onDone}
          onOpenDetails={onOpenDetails}
          onClose={onClose}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">等待验收记录同步…</p>
          <button
            type="button"
            className="self-start text-xs text-accent underline"
            onClick={onOpenDetails}
          >
            查看任务详情
          </button>
        </div>
      )}
    </Overlay>
  )
}
