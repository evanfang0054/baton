import type {
  SessionEventRecord,
  SessionEventsResponse,
  SupervisorMessagesResponse,
} from '@baton/protocol'
import { toast } from '@heroui/react/toast'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CommandProvider, offlineCommand, type CommandSender } from '../../lib/command-context'
import { invalidateDeliveryQueries, queryKeys } from '../../lib/query'
import { createWsClient } from '../../lib/ws'
import { useAppStore } from '../../stores/app'
import { useSupervisorStreamStore } from '../supervisor/stream-store'
import { appendSessionEvents } from './session-cache'
import { isDrawingEditing, useDrawingStore } from '../drawings/drawing-store'
import { previewQueue } from '../drawings/preview-renderer'

const INVALIDATING_EVENTS = new Set(['task.status', 'approval.request', 'verify.result'])
const TASK_CREATE_TOOLS = ['create_task', 'create_tasks', 'handoff_task'] as const
const TASK_MUTATING_TOOLS = new Set([
  ...TASK_CREATE_TOOLS,
  'retry_task',
  'reopen_task',
  'cancel_task',
  'reply_task',
])
// 总管工具直接写 DB，不经过 canvas WS 命令；这些工具完成后必须主动刷新画布。
const CANVAS_MUTATING_TOOLS = new Set([
  ...TASK_CREATE_TOOLS,
  'create_text',
  'create_agent',
  'create_edge',
  'update_node',
  'arrange_canvas',
])

export function RealtimeProvider({
  workspaceId,
  children,
}: {
  workspaceId: string | null
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const setWsStatus = useAppStore((state) => state.setWsStatus)
  const [send, setSend] = useState<CommandSender | null>(null)
  // 首连会回放全部历史 ws_event；只有挂载之后产生的事件才提示，避免每次刷新弹旧 toast。
  const liveSinceRef = useRef(Date.now())

  useEffect(() => {
    if (!workspaceId) {
      setWsStatus('offline')
      setSend(null)
      return
    }
    // 每次建连（含切换 workspace）都会从 sinceSeq=0 回放历史；以本次建连时间为界。
    liveSinceRef.current = Date.now()
    let invalidateTimer: number | undefined
    const invalidate = () => {
      if (invalidateTimer) return
      invalidateTimer = window.setTimeout(() => {
        invalidateTimer = undefined
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks(workspaceId) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.automation(workspaceId) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.attention })
        const taskId = useAppStore.getState().activeTaskId
        if (taskId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.task(taskId) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.taskAutomation(taskId) })
        }
      }, 100)
    }

    // 每个 chunk 都写缓存会触发 transcript 全量重投影；按帧合并写入。
    const pendingEvents = new Map<string, SessionEventRecord[]>()
    let flushTimer: number | undefined
    const finalizeTimers: number[] = []
    const flush = () => {
      flushTimer = undefined
      for (const [sessionId, records] of pendingEvents) {
        pendingEvents.delete(sessionId)
        const key = queryKeys.sessionEvents(sessionId)
        const cached = queryClient.getQueryData<SessionEventsResponse>(key)
        if (!cached) {
          // 首次历史还没回来：让 REST 重新拉取，避免丢掉这段实时事件。
          void queryClient.invalidateQueries({ queryKey: key })
          continue
        }
        queryClient.setQueryData<SessionEventsResponse>(key, (previous) =>
          appendSessionEvents(previous, records),
        )
      }
    }
    const enqueueEvent = (sessionId: string, record: SessionEventRecord) => {
      const list = pendingEvents.get(sessionId) ?? []
      list.push(record)
      pendingEvents.set(sessionId, list)
      if (!flushTimer) flushTimer = window.setTimeout(flush, 32)
    }

    const client = createWsClient({
      onStatus: (status) => {
        setWsStatus(status)
        if (status !== 'online') {
          // 断线后不会再有 delta/finish；清掉在途流式态，避免输入框永久 busy。
          useSupervisorStreamStore.getState().reset()
          return
        }
        // daemon 重启或首屏失败后，用一次重连把 REST 快照补齐。
        void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces })
        void queryClient.invalidateQueries({ queryKey: queryKeys.automation(workspaceId) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.deliveryCanvases })
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks(workspaceId) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.supervisorStatus })
        void queryClient.invalidateQueries({
          queryKey: queryKeys.supervisorMessages(workspaceId),
        })
      },
      onEvent: (event) => {
        if (event.type === 'session.event') {
          const sessionId = event.payload.sessionId
          const inner = event.payload.event
          // task.status 可能因重连/订阅时序丢失；关键会话事件也触发一次任务刷新。
          if (
            (inner.type === 'CUSTOM' &&
              (inner.name === 'approval.request' || inner.name === 'session.outcome')) ||
            inner.type === 'RUN_STARTED' ||
            inner.type === 'RUN_FINISHED' ||
            inner.type === 'RUN_ERROR'
          ) {
            invalidate()
          }
          if (typeof event.payload.seq !== 'number') {
            // 旧 ws_event 行没有 session seq；回退到 REST 重新拉取。
            void queryClient.invalidateQueries({
              queryKey: queryKeys.sessionEvents(sessionId),
            })
            return
          }
          const record: SessionEventRecord = {
            seq: event.payload.seq,
            type: event.payload.event.type,
            payload: event.payload.event,
            ts: event.ts,
          }
          enqueueEvent(sessionId, record)
          return
        }
        if (event.type === 'supervisor.delta' || event.type === 'supervisor.tool') {
          useSupervisorStreamStore.getState().apply(event.payload)
          if (
            event.type === 'supervisor.tool' &&
            event.payload.phase === 'end' &&
            event.payload.ok !== false &&
            CANVAS_MUTATING_TOOLS.has(event.payload.name)
          ) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.deliveryCanvases })
            if (TASK_MUTATING_TOOLS.has(event.payload.name)) {
              void queryClient.invalidateQueries({ queryKey: queryKeys.tasks(workspaceId) })
            }
          }
          return
        }
        if (event.type === 'supervisor.message') {
          // 观察者通知没有 decision，不是一次模型回合的收尾；错误消息仍要收尾。
          const isTurnReply = event.payload.decision !== null || event.payload.status === 'error'
          const finalize = () => {
            if (isTurnReply) useSupervisorStreamStore.getState().finish()
            const key = queryKeys.supervisorMessages(workspaceId)
            queryClient.setQueryData<SupervisorMessagesResponse>(key, (previous) => {
              if (!previous) return previous
              const exists = previous.messages.some((message) => message.id === event.payload.id)
              return exists
                ? {
                    ...previous,
                    messages: previous.messages.map((message) =>
                      message.id === event.payload.id ? event.payload : message,
                    ),
                  }
                : { ...previous, messages: [...previous.messages, event.payload] }
            })
            // 让 REST 校正 nextBefore / threadId 等分页字段。
            void queryClient.invalidateQueries({ queryKey: key })
            // create_task 不经过 task.status 事件；任务列表/看板必须在这里刷新。
            void queryClient.invalidateQueries({ queryKey: queryKeys.tasks(workspaceId) })
            // 工具事件丢失时的兜底：本轮有画布写入就再刷新一次。
            if (
              event.payload.toolCalls.some(
                (call) => call.ok && CANVAS_MUTATING_TOOLS.has(call.name),
              )
            ) {
              void queryClient.invalidateQueries({ queryKey: queryKeys.deliveryCanvases })
            }
            const taskId = event.payload.decision?.taskId
            if (taskId) {
              void queryClient.invalidateQueries({ queryKey: queryKeys.task(taskId) })
            }
          }
          // 模型可能把一大段文本一次性吐出来；让流式气泡先按帧展示完，
          // 再切到最终消息，避免肉眼看到“整段闪现”。短回复几乎没有延迟。
          const streaming =
            isTurnReply && useSupervisorStreamStore.getState().status === 'streaming'
          const delay = streaming
            ? Math.min(900, Math.max(120, Math.round(event.payload.content.length * 2)))
            : 0
          if (delay > 0) {
            finalizeTimers.push(window.setTimeout(finalize, delay))
          } else {
            finalize()
          }
          return
        }
        if (event.type === 'notice') {
          if (event.payload.workspaceId && event.payload.workspaceId !== workspaceId) return
          void queryClient.invalidateQueries({ queryKey: queryKeys.notices(workspaceId) })
          if (event.payload.kind === 'digest' && event.ts >= liveSinceRef.current) {
            toast.info('总管汇报已生成')
          }
          return
        }
        if (event.type === 'error') {
          toast.danger(event.payload.message)
          return
        }
        if (event.type === 'review.preliminary') {
          void queryClient.invalidateQueries({ queryKey: queryKeys.task(event.payload.taskId) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.tasks(workspaceId) })
          return
        }
        if (event.type === 'review.auto_decided') {
          void queryClient.invalidateQueries({ queryKey: queryKeys.task(event.payload.taskId) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.tasks(workspaceId) })
          if (event.payload.decision === 'auto_approve') {
            toast.info('任务已自动通过验收，可 reopen 撤回')
          }
          return
        }
        if (event.type === 'context.injected') {
          void queryClient.invalidateQueries({ queryKey: queryKeys.deliveryCanvases })
          void queryClient.invalidateQueries({ queryKey: queryKeys.tasks(workspaceId) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.task(event.payload.taskId) })
          return
        }
        if (event.type === 'delivery.updated') {
          void invalidateDeliveryQueries(queryClient, workspaceId, event.payload.deliveryId)
          return
        }
        if (event.type === 'artifact.updated') {
          const { deliveryId, artifactId, previewStale } = event.payload
          if (previewStale) {
            if (isDrawingEditing(artifactId)) {
              useDrawingStore.getState().markConflict(artifactId)
            } else {
              previewQueue.enqueue(deliveryId, artifactId)
            }
          }
          void queryClient.invalidateQueries({ queryKey: queryKeys.artifacts(deliveryId) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.delivery(deliveryId) })
          void queryClient.invalidateQueries({
            queryKey: queryKeys.deliveryCanvas(workspaceId, deliveryId),
          })
          return
        }
        if (event.type === 'annotation.updated') {
          const { deliveryId } = event.payload
          if (deliveryId) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.annotations(deliveryId) })
            void queryClient.invalidateQueries({ queryKey: queryKeys.delivery(deliveryId) })
          } else {
            void queryClient.invalidateQueries({
              queryKey: queryKeys.workspaceAnnotations(workspaceId),
            })
          }
          return
        }
        if (INVALIDATING_EVENTS.has(event.type)) invalidate()
      },
    })
    setSend(() => client.sendCommand)
    return () => {
      client.close()
      if (invalidateTimer) window.clearTimeout(invalidateTimer)
      if (flushTimer) window.clearTimeout(flushTimer)
      for (const timer of finalizeTimers) window.clearTimeout(timer)
    }
  }, [workspaceId, queryClient, setWsStatus])

  return <CommandProvider send={send ?? offlineCommand}>{children}</CommandProvider>
}
