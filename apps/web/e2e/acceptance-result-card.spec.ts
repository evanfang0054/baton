import { expect, test } from '@playwright/test'
import {
  acceptanceBundle,
  acceptanceSummary,
  agentNode,
  mockWorkspace,
  sceneDetail,
  task,
  wsRecorder,
} from './m6-helpers'

const passSummary = acceptanceSummary({
  counts: { total: 4, pass: 4, fail: 0, pending: 0, waived: 0 },
  verdict: 'pass',
  topFailures: [],
})

function passBundle() {
  const bundle = acceptanceBundle({ acceptance: passSummary })
  const items = bundle.items.slice(0, 1).map((item) => ({ ...item, status: 'pass' as const }))
  bundle.items = items
  bundle.report.acceptance.items = items
  bundle.report.acceptance.counts = passSummary.counts
  return bundle
}

function reviewTask() {
  return task({
    id: 't1',
    nodeId: 'a1',
    title: '待验收任务',
    status: 'review',
    attention: 'needs_review',
    acceptance: passSummary,
  })
}

test('canvas result card approves in one click', async ({ page }) => {
  const commands: Array<{ type?: string; payload?: unknown }> = []
  await page.routeWebSocket('**/ws', wsRecorder(commands))
  await mockWorkspace(page, {
    nodes: [agentNode('a1', 420, 80)],
    tasks: [reviewTask()],
    taskDetail: sceneDetail(),
    reviewDetail: {
      autoDecision: {
        decision: 'human',
        gate: 'prefilter',
        reasons: ['auto_acceptance_off'],
        evaluatedAt: 1,
        policyVersion: 'p1',
        contractId: 'ac1',
        contractVersion: 1,
        contractRevision: 0,
        reportHash: 'h1',
      },
    },
    acceptance: passBundle(),
  })

  await page.goto('/?workspace=w1&delivery=d1')
  await page.getByRole('button', { name: '验收任务 待验收任务' }).click()
  const card = page.getByRole('dialog', { name: '验收' })
  await expect(card.getByText('校验通过 · 验收项 4/4 通过')).toBeVisible()
  await expect(card.getByText('自动验收未开启')).toBeVisible()
  await card.screenshot({
    path: 'docs/evidence/2026-12-07-m11-acceptance-card/result-card-one-click.png',
  })
  await card.getByRole('button', { name: '通过' }).click()

  await expect
    .poll(() => commands.find((command) => command.type === 'review.decide')?.payload)
    .toMatchObject({ decision: 'approve' })
})

test('sensitive path confirms inside the result card', async ({ page }) => {
  const commands: Array<{ type?: string; payload?: unknown }> = []
  await page.routeWebSocket('**/ws', wsRecorder(commands))
  await mockWorkspace(page, {
    nodes: [agentNode('a1', 420, 80)],
    tasks: [reviewTask()],
    taskDetail: sceneDetail(),
    reviewDetail: {
      autoDecision: {
        decision: 'human',
        gate: 'redline',
        reasons: ['sensitive_path'],
        evaluatedAt: 1,
        policyVersion: 'p1',
        contractId: 'ac1',
        contractVersion: 1,
        contractRevision: 0,
        reportHash: 'h1',
      },
    },
    acceptance: passBundle(),
  })

  await page.goto('/?workspace=w1&delivery=d1')
  await page.getByRole('button', { name: '验收任务 待验收任务' }).click()
  const card = page.getByRole('dialog', { name: '验收' })
  await expect(card.getByText('改动命中敏感路径').first()).toBeVisible()
  await card.getByRole('button', { name: '通过' }).click()
  await expect(card.getByText('改动命中敏感路径，仍要通过吗？')).toBeVisible()
  await expect(card.getByLabel('通过理由')).toHaveValue(/改动命中敏感路径/)
  await card.screenshot({
    path: 'docs/evidence/2026-12-07-m11-acceptance-card/result-card-redline.png',
  })
  await card.getByRole('button', { name: '确认通过' }).click()

  await expect
    .poll(() => commands.find((command) => command.type === 'review.decide')?.payload)
    .toMatchObject({
      decision: 'approve',
      overrideReason: expect.stringContaining('改动命中敏感路径'),
    })
})

test('details stay collapsed until requested', async ({ page }) => {
  await page.routeWebSocket('**/ws', wsRecorder([]))
  await mockWorkspace(page, {
    nodes: [agentNode('a1', 420, 80)],
    tasks: [reviewTask()],
    taskDetail: sceneDetail(),
    acceptance: passBundle(),
  })

  await page.goto('/?workspace=w1&delivery=d1')
  await page.getByRole('button', { name: '验收任务 待验收任务' }).click()
  await page.getByRole('dialog', { name: '验收' }).getByRole('button', { name: '详情' }).click()

  const detail = page.getByTestId('task-detail')
  await expect(detail.getByRole('region', { name: /验收成果/ })).toBeVisible()
  await expect(detail.getByText('验收报告')).toHaveCount(0)
  await detail.getByRole('button', { name: '查看完整详情' }).click()
  await expect(detail.getByText('验收报告')).toBeVisible()
  await page.screenshot({
    path: 'docs/evidence/2026-12-07-m11-acceptance-card/result-card-details.png',
    fullPage: true,
  })
  await detail.getByRole('button', { name: '收起详情' }).click()
  await expect(detail.getByText('验收报告')).toHaveCount(0)
})

test('mobile shows the result card first', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.routeWebSocket('**/ws', wsRecorder([]))
  await mockWorkspace(page, {
    nodes: [agentNode('a1', 420, 80)],
    tasks: [reviewTask()],
    taskDetail: sceneDetail(),
    acceptance: passBundle(),
  })

  await page.goto('/?workspace=w1&task=t1')
  const scroll = page.getByTestId('mobile-task-scroll')
  await expect(scroll.getByRole('region', { name: /验收成果/ })).toBeVisible()
  await expect(scroll.getByRole('button', { name: '通过' })).toBeVisible()
  await page.screenshot({
    path: 'docs/evidence/2026-12-07-m11-acceptance-card/result-card-mobile.png',
  })
  await scroll.getByRole('button', { name: '查看完整详情' }).click()
  await expect(scroll.getByText('验收报告')).toBeVisible()
})
