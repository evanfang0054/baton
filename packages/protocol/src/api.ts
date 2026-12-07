import { z } from 'zod'
import { Id, Timestamp } from './common.js'
import { Attention, Engine, SessionOutcome, TaskStatus } from './enums.js'
import { TaskStatusCause } from './events.js'
import { FailureSummary } from './task-failure.js'
import {
  AcceptanceContract,
  AcceptanceItems,
  AcceptanceReport,
  AcceptanceRun,
  AnnotationBBox,
  AnnotationStatus,
  AnnotationSummary,
  Annotation,
  Approval,
  Artifact,
  ArtifactKind,
  Audit,
  Canvas,
  DeliveryDetail,
  DeliverySummary,
  Edge,
  Event,
  Node,
  Notice,
  Review,
  SessionView,
  Task,
  TaskAcceptanceSummary,
  TaskDetail,
  Workspace,
} from './entities/index.js'

export const WorkspaceCreateInput = z.object({
  name: z.string().min(1),
  relPath: z.string().min(1),
})
export type WorkspaceCreateInput = z.infer<typeof WorkspaceCreateInput>

export const WorkspaceListResponse = z.object({ workspaces: z.array(Workspace) })
export type WorkspaceListResponse = z.infer<typeof WorkspaceListResponse>

export const WorkspaceCreateResponse = z.object({ workspace: Workspace, canvas: Canvas })
export type WorkspaceCreateResponse = z.infer<typeof WorkspaceCreateResponse>

export const WorkspaceTrustInput = z.object({
  trusted: z.boolean(),
  projectHooks: z.enum(['off', 'on']).optional(),
})
export type WorkspaceTrustInput = z.infer<typeof WorkspaceTrustInput>

export const WorkspaceTrustResponse = z.object({ workspace: Workspace })
export type WorkspaceTrustResponse = z.infer<typeof WorkspaceTrustResponse>

export const WorkspaceCapabilitiesResponse = z.object({ worktree: z.boolean() })
export type WorkspaceCapabilitiesResponse = z.infer<typeof WorkspaceCapabilitiesResponse>

/**
 * 目录选择器只暴露 root 内的相对路径；不返回本机绝对路径。
 * path 省略表示 root，q 非空时递归搜索目录名。
 */
export const WorkspaceBrowseQuery = z.object({
  path: z.string().max(1024).optional(),
  q: z.string().trim().max(200).optional(),
})
export type WorkspaceBrowseQuery = z.infer<typeof WorkspaceBrowseQuery>

export const WorkspaceBrowseEntry = z.object({
  name: z.string().min(1),
  relPath: z.string().min(1),
  hasGit: z.boolean(),
})
export type WorkspaceBrowseEntry = z.infer<typeof WorkspaceBrowseEntry>

export const WorkspaceBrowseResponse = z.object({
  path: z.string(),
  parent: z.string().nullable(),
  entries: z.array(WorkspaceBrowseEntry),
  truncated: z.boolean(),
  searching: z.boolean(),
})
export type WorkspaceBrowseResponse = z.infer<typeof WorkspaceBrowseResponse>

/**
 * 外部文件先落到 workspace 的 .baton/uploads/，再以相对路径挂到 file 节点。
 * 这样上下文装配仍走同一条 workspace 读取与 jail 校验，不需要第二套文件存储。
 */
export const WorkspaceUploadInput = z.object({
  name: z.string().min(1).max(200),
  mime: z.string().min(1).max(200).optional(),
  dataBase64: z.string().min(1).max(14_000_000),
})
export type WorkspaceUploadInput = z.infer<typeof WorkspaceUploadInput>

export const WorkspaceUploadResponse = z.object({
  file: z.object({
    name: z.string().min(1),
    path: z.string().min(1),
    mime: z.string().nullable(),
    size: z.number().int().nonnegative(),
  }),
})
export type WorkspaceUploadResponse = z.infer<typeof WorkspaceUploadResponse>

/** 跨项目通知：只包含需要人处理、且已绑定需求的任务。 */
export const AttentionInboxKind = z.enum([
  'needs_approval',
  'needs_reply',
  'needs_attention',
  'needs_review',
  'acceptance',
  'failed',
])
export type AttentionInboxKind = z.infer<typeof AttentionInboxKind>

export const AttentionInboxItem = z.object({
  workspaceId: Id,
  workspaceName: z.string().min(1).max(200),
  deliveryId: Id,
  deliveryTitle: z.string().min(1).max(200),
  stageKey: z.string().max(32).nullable(),
  taskId: Id,
  title: z.string().min(1).max(500),
  kind: AttentionInboxKind,
  waitingSince: Timestamp.nullable(),
})
export type AttentionInboxItem = z.infer<typeof AttentionInboxItem>

export const AttentionInboxQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
})
export type AttentionInboxQuery = z.infer<typeof AttentionInboxQuery>

export const AttentionInboxResponse = z.object({
  items: z.array(AttentionInboxItem),
  total: z.number().int().nonnegative(),
})
export type AttentionInboxResponse = z.infer<typeof AttentionInboxResponse>

export const EngineStatus = z.object({
  engine: Engine,
  status: z.enum(['available', 'unknown', 'unavailable']),
  reason: z.string().optional(),
})
export type EngineStatus = z.infer<typeof EngineStatus>

export const EngineListResponse = z.object({ engines: z.array(EngineStatus) })
export type EngineListResponse = z.infer<typeof EngineListResponse>

export const CanvasQuery = z.object({ workspaceId: Id, deliveryId: Id.optional() })
export type CanvasQuery = z.infer<typeof CanvasQuery>

export const CanvasResponse = z.object({
  canvas: Canvas,
  nodes: z.array(Node),
  edges: z.array(Edge),
})
export type CanvasResponse = z.infer<typeof CanvasResponse>

export const TaskListQuery = z.object({
  workspaceId: Id,
  status: TaskStatus.optional(),
})
export type TaskListQuery = z.infer<typeof TaskListQuery>

export const TaskSummary = Task.extend({
  attention: Attention,
  waitingSince: Timestamp.nullable(),
  acceptance: TaskAcceptanceSummary.nullable().default(null),
  /** 最近一次 review 是否由自动验收通过；看板「自动通过」徽标用。 */
  autoAccepted: z.boolean().optional(),
})
export type TaskSummary = z.infer<typeof TaskSummary>

export const TaskListResponse = z.object({ tasks: z.array(TaskSummary) })
export type TaskListResponse = z.infer<typeof TaskListResponse>

export const SessionEventsQuery = z.object({
  sinceSeq: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
})
export type SessionEventsQuery = z.infer<typeof SessionEventsQuery>

export const SessionEventRecord = Event.pick({
  seq: true,
  type: true,
  payload: true,
  ts: true,
})
export type SessionEventRecord = z.infer<typeof SessionEventRecord>

export const SessionEventsResponse = z.object({
  sessionId: Id,
  events: z.array(SessionEventRecord),
  nextSeq: z.number().int().nonnegative(),
  hasMore: z.boolean(),
})
export type SessionEventsResponse = z.infer<typeof SessionEventsResponse>

export const DiffFile = z.object({
  path: z.string(),
  oldPath: z.string().optional(),
  status: z.enum(['modified', 'added', 'deleted', 'renamed', 'binary']),
  insertions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  patch: z.string(),
})
export type DiffFile = z.infer<typeof DiffFile>

export const DiffSnapshot = z.object({
  v: z.literal(1),
  capturedAt: Timestamp,
  baseRef: z.literal('HEAD'),
  truncated: z.boolean(),
  /** git 状态读取失败/非 repo 时为 true；与“干净 diff”区分，自动验收必须 fail-closed。 */
  captureFailed: z.boolean().default(false),
  files: z.array(DiffFile),
})
export type DiffSnapshot = z.infer<typeof DiffSnapshot>

export const ReviewView = Review.extend({ diffAvailable: z.boolean() })
export type ReviewView = z.infer<typeof ReviewView>

export const ReviewDiffResponse = z.object({
  reviewId: Id,
  taskId: Id,
  snapshot: DiffSnapshot,
})
export type ReviewDiffResponse = z.infer<typeof ReviewDiffResponse>

export const TaskDetailResponse = z.object({
  task: TaskDetail,
  contextInvalid: z.boolean().default(false),
  originInvalid: z.boolean().default(false),
  sessions: z.array(SessionView),
  approvals: z.array(Approval),
  review: ReviewView.nullable(),
  waitingSince: Timestamp.nullable(),
  attention: Attention,
  acceptance: TaskAcceptanceSummary.nullable().default(null),
  lastFailure: FailureSummary.nullable().default(null),
  lastOutcome: z
    .object({ outcome: SessionOutcome, reason: z.string().nullable() })
    .nullable()
    .default(null),
  annotations: z.array(AnnotationSummary).optional(),
  delivery: DeliverySummary.nullable().optional(),
})
export type TaskDetailResponse = z.infer<typeof TaskDetailResponse>

export const TaskAcceptanceResponse = z.object({
  contract: AcceptanceContract,
  items: AcceptanceItems,
  run: AcceptanceRun.nullable(),
  report: AcceptanceReport,
})
export type TaskAcceptanceResponse = z.infer<typeof TaskAcceptanceResponse>

export const TaskHistoryQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(200),
  beforeOrdinal: z.coerce.number().int().nonnegative().optional(),
})
export type TaskHistoryQuery = z.infer<typeof TaskHistoryQuery>

export const TaskStatusHistoryItem = z.object({
  ordinal: z.number().int().nonnegative(),
  ts: Timestamp,
  status: TaskStatus,
  previousStatus: TaskStatus,
  retryCount: z.number().int().nonnegative(),
  cause: TaskStatusCause.optional(),
  attention: Attention.optional(),
})
export type TaskStatusHistoryItem = z.infer<typeof TaskStatusHistoryItem>

export const TaskHistoryResponse = z.object({
  taskId: Id,
  statusEvents: z.array(TaskStatusHistoryItem),
  sessions: z.array(SessionView),
  reviews: z.array(ReviewView),
  nextBeforeOrdinal: z.number().int().nonnegative().optional(),
})
export type TaskHistoryResponse = z.infer<typeof TaskHistoryResponse>

export const KillSwitchInput = z.object({ enabled: z.boolean() })
export type KillSwitchInput = z.infer<typeof KillSwitchInput>

export const KillSwitchResponse = z.object({
  killSwitch: z.boolean(),
  killSwitchForced: z.boolean(),
})
export type KillSwitchResponse = z.infer<typeof KillSwitchResponse>

export const NoticeListQuery = z.object({
  workspaceId: Id.optional(),
  kind: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.coerce.number().int().nonnegative().optional(),
})
export type NoticeListQuery = z.infer<typeof NoticeListQuery>

export const NoticeListResponse = z.object({
  notices: z.array(Notice),
  nextBefore: Timestamp.optional(),
})
export type NoticeListResponse = z.infer<typeof NoticeListResponse>

export const DigestGenerateResponse = z.object({ notice: Notice })
export type DigestGenerateResponse = z.infer<typeof DigestGenerateResponse>

export const AuditListQuery = z.object({
  actionPrefix: z
    .string()
    .regex(/^[a-z._]{1,64}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.coerce.number().int().nonnegative().optional(),
})
export type AuditListQuery = z.infer<typeof AuditListQuery>

export const AuditListResponse = z.object({
  entries: z.array(Audit),
  nextBefore: Timestamp.optional(),
})
export type AuditListResponse = z.infer<typeof AuditListResponse>

export const DeliveryListQuery = z.object({ workspaceId: Id })
export type DeliveryListQuery = z.infer<typeof DeliveryListQuery>

export const DeliveryListResponse = z.object({ deliveries: z.array(DeliverySummary) })
export type DeliveryListResponse = z.infer<typeof DeliveryListResponse>

export const DeliveryCreateInput = z.object({
  workspaceId: Id,
  title: z.string().min(1).max(200),
  goal: z.string().min(1).max(2000),
  playbookId: z.string().min(1).max(64).optional(),
  contextNodeIds: z.array(Id).max(40).default([]),
  engine: Engine.default('claude-sdk'),
})
export type DeliveryCreateInput = z.infer<typeof DeliveryCreateInput>

export const DeliveryCreateResponse = z.object({
  delivery: DeliveryDetail,
  taskId: Id,
})
export type DeliveryCreateResponse = z.infer<typeof DeliveryCreateResponse>

export const DeliveryDetailResponse = z.object({ delivery: DeliveryDetail })
export type DeliveryDetailResponse = z.infer<typeof DeliveryDetailResponse>

export const DeliveryActionResponse = z.object({
  taskId: Id.nullable(),
  ack: z.record(z.string(), z.unknown()).optional(),
})
export type DeliveryActionResponse = z.infer<typeof DeliveryActionResponse>

export const ArtifactListResponse = z.object({ artifacts: z.array(Artifact) })
export type ArtifactListResponse = z.infer<typeof ArtifactListResponse>

export const ArtifactCreateInput = z.object({
  stageKey: z.string().min(1).max(32),
  kind: ArtifactKind,
  name: z.string().min(1).max(120),
})
export type ArtifactCreateInput = z.infer<typeof ArtifactCreateInput>

export const ArtifactSaveInput = z.object({
  previewBase64: z.string().max(14_000_000).optional(),
  sourceBase64: z.string().max(14_000_000).optional(),
  svgBase64: z.string().max(14_000_000).optional(),
  /** source：编辑器自动保存；full：显式保存/关闭；preview：后台缩略图渲染。 */
  mode: z.enum(['full', 'source', 'preview']).default('full'),
})
export type ArtifactSaveInput = z.infer<typeof ArtifactSaveInput>

export const ArtifactResponse = z.object({ artifact: Artifact })
export type ArtifactResponse = z.infer<typeof ArtifactResponse>

export const AnnotationListQuery = z.object({
  stageKey: z.string().min(1).max(32).optional(),
  status: AnnotationStatus.optional(),
})
export type AnnotationListQuery = z.infer<typeof AnnotationListQuery>

export const AnnotationListResponse = z.object({ annotations: z.array(AnnotationSummary) })
export type AnnotationListResponse = z.infer<typeof AnnotationListResponse>

const AnnotationCreateBase = z.object({
  targetNodeIds: z.array(Id).max(20).default([]),
  targetArtifactId: Id.nullable().optional(),
  note: z.string().max(2000).default(''),
  strokesJson: z.string().min(2).max(2_000_000),
  bbox: AnnotationBBox,
  imageBase64: z.string().min(1).max(14_000_000),
})

export const AnnotationCreateInput = AnnotationCreateBase.extend({
  stageKey: z.string().min(1).max(32),
})
export type AnnotationCreateInput = z.infer<typeof AnnotationCreateInput>

/** 工作区级标注没有交付与阶段，targetArtifactId 也不适用。 */
export const WorkspaceAnnotationCreateInput = AnnotationCreateBase.omit({
  targetArtifactId: true,
})
export type WorkspaceAnnotationCreateInput = z.infer<typeof WorkspaceAnnotationCreateInput>

export const AnnotationUpdateInput = z.object({
  note: z.string().max(2000).optional(),
  status: AnnotationStatus.optional(),
})
export type AnnotationUpdateInput = z.infer<typeof AnnotationUpdateInput>

export const AnnotationResponse = z.object({ annotation: AnnotationSummary })
export type AnnotationResponse = z.infer<typeof AnnotationResponse>

/** 画布重绘需要完整笔画；总管工具仍只拿 summary，不返回 strokes。 */
export const AnnotationDetailResponse = z.object({ annotation: Annotation })
export type AnnotationDetailResponse = z.infer<typeof AnnotationDetailResponse>
