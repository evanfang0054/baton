import { z } from 'zod'
import { AttentionItem } from './attention.js'
import { DIGEST_AUTO_ACCEPTED_MAX, DigestAutoAcceptedRef } from './automation.js'
import { Id, Timestamp } from './common.js'
import { Engine, TaskStatus } from './enums.js'
import { AppError } from './errors.js'
import { TaskTemplateId } from './task-template.js'

/**
 * supervisor-chat 是总管链路；supervisor-review 是总管派出的验收员任务。
 * 其余值是给外部 Source 预留的枚举值。
 */
export const SourceKind = z.enum([
  'supervisor-chat',
  'supervisor-review',
  'canvas',
  'github',
  'feishu',
])
export type SourceKind = z.infer<typeof SourceKind>

export const Actor = z.object({
  id: z.string().min(1),
  kind: z.enum(['human', 'bot', 'system']),
  source: SourceKind,
  displayName: z.string().optional(),
})
export type Actor = z.infer<typeof Actor>

export const Trigger = z.object({
  id: Id,
  source: SourceKind,
  sourceRef: z.string().optional(),
  threadId: Id,
  actor: Actor,
  text: z.string().min(1).max(8000),
  receivedAt: Timestamp,
  meta: z.record(z.string(), z.unknown()).default({}),
})
export type Trigger = z.infer<typeof Trigger>

export const SupervisorThread = z.object({
  id: Id,
  workspaceId: Id,
  source: SourceKind,
  createdAt: Timestamp,
  updatedAt: Timestamp,
})
export type SupervisorThread = z.infer<typeof SupervisorThread>

export const Strength = z.enum(['explicit', 'inferred'])
export type Strength = z.infer<typeof Strength>

export const TaskAction = z.enum([
  'retry',
  'reopen',
  'cancel',
  'reply',
  'inject_context',
  'handoff',
  'update_canvas',
  'enqueue',
  'apply_plan',
])
export type TaskAction = z.infer<typeof TaskAction>

export const SupervisorMode = z.enum(['explicit', 'observe', 'auto'])
export type SupervisorMode = z.infer<typeof SupervisorMode>

export const DecisionKind = z.enum(['create_task', 'query_status', 'chat', 'error'])
export type DecisionKind = z.infer<typeof DecisionKind>

export const ToolCallRecord = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  args: z.unknown(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.string().optional(),
})
export type ToolCallRecord = z.infer<typeof ToolCallRecord>

export const SupervisorDecision = z.object({
  id: Id,
  threadId: Id,
  triggerId: Id,
  messageId: Id,
  kind: DecisionKind,
  strength: Strength,
  mode: SupervisorMode,
  reason: z.string(),
  taskId: Id.nullable(),
  toolCalls: z.array(ToolCallRecord),
  createdAt: Timestamp,
})
export type SupervisorDecision = z.infer<typeof SupervisorDecision>

/**
 * 汇报投递到会话时的快照。items 是生成时刻的注意力项，
 * 历史消息不随任务状态变化，避免聊天记录被后续状态改写。
 */
export const SupervisorDigestMeta = z
  .object({
    noticeId: Id,
    trigger: z.enum(['manual', 'schedule', 'attention']),
    generatedAt: Timestamp,
    items: z.array(AttentionItem).max(20),
    autoAccepted: z.array(DigestAutoAcceptedRef).max(DIGEST_AUTO_ACCEPTED_MAX).optional(),
    /** 窗口内自动通过总数；autoAccepted 只是截断后的展示列表。 */
    autoAcceptedTotal: z.number().int().nonnegative().optional(),
  })
  .strict()
export type SupervisorDigestMeta = z.infer<typeof SupervisorDigestMeta>

export const SupervisorMessageMeta = z
  .object({
    contextNodeIds: z.array(Id),
    targetNodeId: Id.nullable(),
    digest: SupervisorDigestMeta.nullable().default(null),
    deliveryId: Id.nullable().default(null),
    stageKey: z.string().max(32).nullable().default(null),
  })
  .strict()
export type SupervisorMessageMeta = z.infer<typeof SupervisorMessageMeta>

export const SupervisorMessage = z.object({
  id: Id,
  threadId: Id,
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  toolCalls: z.array(ToolCallRecord).default([]),
  decision: SupervisorDecision.nullable().default(null),
  meta: SupervisorMessageMeta.nullable().default(null),
  status: z.enum(['ok', 'error']).default('ok'),
  error: AppError.nullable().default(null),
  createdAt: Timestamp,
})
export type SupervisorMessage = z.infer<typeof SupervisorMessage>

export const SupervisorSendInput = z
  .object({
    workspaceId: Id,
    threadId: Id.optional(),
    requestId: Id,
    text: z.string().min(1).max(8000),
    contextNodeIds: z.array(Id).max(40).default([]),
    targetNodeId: Id.optional(),
    deliveryId: Id.optional(),
    stageKey: z.string().min(1).max(32).optional(),
  })
  .strict()
export type SupervisorSendInput = z.infer<typeof SupervisorSendInput>

export const TaskOrigin = z
  .object({
    source: SourceKind,
    triggerId: Id,
    threadId: Id,
    actor: Actor,
    workspaceId: Id,
    targetNodeId: Id,
    contextNodeIds: z.array(Id).max(40),
    policyVersion: z.string().min(1),
    promptVersion: z.string().min(1),
    scope: z.literal('task').optional(),
    strength: Strength.optional(),
    allowedActions: z.array(TaskAction).max(16).optional(),
    mandateVersion: z.string().min(1).optional(),
    /** 验收员任务指向被验收的任务与那一轮 review，避免旧结论误批新尝试。 */
    reviewOfTaskId: Id.optional(),
    reviewOfReviewId: Id.optional(),
    /** 建单时匹配到的模板；验收 seed 只进 verifier prompt，不拼进任务 prompt。 */
    templateId: TaskTemplateId.optional(),
    acceptanceSeed: z.array(z.string().min(1).max(200)).max(5).optional(),
    createdAt: Timestamp,
  })
  .strict()
export type TaskOrigin = z.infer<typeof TaskOrigin>

/** create_task 工具返回的任务卡；web 从 ToolCallRecord.result 读取。 */
export const SupervisorTaskCard = z.object({
  taskId: Id,
  title: z.string().min(1),
  target: z.object({ id: Id, title: z.string().min(1), engine: Engine }),
  contextCount: z.number().int().nonnegative(),
  status: z.enum(['todo', 'queued']),
})
export type SupervisorTaskCard = z.infer<typeof SupervisorTaskCard>

/** handoff_task 的返回结构；web 从 ToolCallRecord.result 读取。 */
export const SupervisorHandoffInfo = z.object({
  nodeId: Id,
  fromTaskId: Id,
  fromTitle: z.string(),
  fromStatus: TaskStatus,
  worktree: z.boolean(),
  warnings: z.array(z.string()),
})
export type SupervisorHandoffInfo = z.infer<typeof SupervisorHandoffInfo>

export const SupervisorHandoffResult = z.object({
  task: SupervisorTaskCard,
  handoff: SupervisorHandoffInfo,
  startError: z.string().optional(),
})
export type SupervisorHandoffResult = z.infer<typeof SupervisorHandoffResult>

export const SupervisorStatusResponse = z.object({
  configured: z.boolean(),
  model: z.string().optional(),
  mode: SupervisorMode,
  policyVersion: z.string(),
  errorCode: z.string().optional(),
})
export type SupervisorStatusResponse = z.infer<typeof SupervisorStatusResponse>

export const SupervisorMessagesQuery = z.object({
  workspaceId: Id,
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: Id.optional(),
})
export type SupervisorMessagesQuery = z.infer<typeof SupervisorMessagesQuery>

export const SupervisorMessagesResponse = z.object({
  threadId: Id.nullable(),
  messages: z.array(SupervisorMessage),
  nextBefore: Id.optional(),
})
export type SupervisorMessagesResponse = z.infer<typeof SupervisorMessagesResponse>

/** 仅类型/协议预留；v0 不建表、不产生流程。 */
export const Subscription = z.object({
  id: Id,
  threadId: Id,
  taskId: Id,
  kind: z.enum(['canvas', 'external']),
  status: z.enum(['active', 'ended']),
  createdAt: Timestamp,
})
export type Subscription = z.infer<typeof Subscription>

export const Admission = z.object({
  source: SourceKind,
  scope: z.string().min(1),
  mode: z.enum(['explicit', 'inferred', 'ignore']),
  allowedActors: z.array(z.string()),
})
export type Admission = z.infer<typeof Admission>

export const SupervisorPolicy = z.object({
  mode: SupervisorMode,
  allowedTools: z.array(z.string()),
  maxSteps: z.number().int().positive(),
  timeoutMs: z.number().int().positive(),
  maxOutputTokens: z.number().int().positive(),
})
export type SupervisorPolicy = z.infer<typeof SupervisorPolicy>
