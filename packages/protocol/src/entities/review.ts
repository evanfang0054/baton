import { z } from 'zod'
import { AutoAcceptanceDecision } from '../acceptance-auto.js'
import { DiffStat, Id, Timestamp } from '../common.js'
import { ReviewVerdict } from '../enums.js'

export const PreliminaryVerdict = z.enum(['pass', 'fail', 'unknown'])
export type PreliminaryVerdict = z.infer<typeof PreliminaryVerdict>

export const Review = z.object({
  id: Id,
  taskId: Id,
  /** 人的验收决定；null 表示尚未决定，不要用它表达 verify 结果。 */
  verdict: ReviewVerdict.nullable(),
  /** 机器验收结果；review 行只在 verify 执行后创建，因此必填。 */
  verifyExitCode: z.number().int(),
  verifyOutput: z.string(),
  diffStat: DiffStat,
  decidedAt: Timestamp.nullable(),
  /** 验收员的初步建议；只作参考，不代表人的最终决定。 */
  preliminaryVerdict: PreliminaryVerdict.nullable().default(null),
  preliminaryReason: z.string().max(2000).nullable().default(null),
  preliminaryAt: Timestamp.nullable().default(null),
  /** 谁做的决定；null 表示旧数据，按人审处理。 */
  decidedBy: z.enum(['human', 'auto']).nullable().default(null),
  /** 自动验收闸门结果；dry-run 也会写入，供 UI 解释“为什么需要我”。 */
  autoDecision: AutoAcceptanceDecision.nullable().default(null),
})
export type Review = z.infer<typeof Review>
