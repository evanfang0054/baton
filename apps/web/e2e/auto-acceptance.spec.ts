import { expect, test } from '@playwright/test'
import { agentNode, mockWorkspace, sceneDetail, task, wsRecorder } from './m6-helpers'

const humanDecision = {
  decision: 'human' as const,
  gate: 'redline' as const,
  reasons: ['sensitive_path' as const],
  evaluatedAt: 4,
  policyVersion: 'p1',
  contractId: 'ac1',
  contractVersion: 1,
  contractRevision: 0,
  reportHash: 'h1',
}

test('低风险任务自动通过后显示自动通过且不再要求人审', async ({ page }) => {
  await page.routeWebSocket('**/ws', wsRecorder([]))
  const done = task({
    id: 't1',
    status: 'done',
    attention: 'none',
    waitingSince: null,
    autoAccepted: true,
  })
  const detail = sceneDetail()
  await mockWorkspace(page, {
    nodes: [agentNode('a1', 420, 80)],
    tasks: [done],
    taskDetail: {
      ...detail,
      task: { ...detail.task, status: 'done' },
      attention: 'none',
      waitingSince: null,
    },
    reviewDetail: { verdict: 'approved', decidedBy: 'auto', decidedAt: 5, autoDecision: null },
  })

  await page.goto('/?workspace=w1')
  await page.getByRole('button', { name: '任务', exact: true }).click()

  const board = page.getByTestId('task-board-overlay')
  await expect(board.getByText('自动通过')).toBeVisible()
  await page.screenshot({
    path: 'docs/evidence/2026-12-03-m10-auto-acceptance/playwright-01-auto-accepted.png',
    fullPage: true,
  })
  await board.getByText('任务', { exact: true }).click()
  await expect(page.getByTestId('task-detail')).toBeVisible()
  await expect(page.getByText('为什么需要我')).toHaveCount(0)
  await expect(page.getByTestId('task-detail').getByRole('button', { name: '通过' })).toHaveCount(
    0,
  )
})

test('敏感路径任务保持人审并预填通过理由', async ({ page }) => {
  await page.routeWebSocket('**/ws', wsRecorder([]))
  const reviewTask = task({ id: 't1', title: '敏感任务', status: 'review' })
  await mockWorkspace(page, {
    nodes: [agentNode('a1', 420, 80)],
    tasks: [reviewTask],
    taskDetail: sceneDetail(),
    reviewDetail: { autoDecision: humanDecision },
  })

  await page.goto('/?workspace=w1')
  await page.getByRole('button', { name: '任务', exact: true }).click()
  const board = page.getByTestId('task-board-overlay')
  await board.getByText('敏感任务').click()

  await expect(page.getByText('为什么需要我')).toBeVisible()
  await expect(page.getByText('改动命中敏感路径')).toBeVisible()
  await expect(page.getByText('自动通过')).toHaveCount(0)

  await page.getByTestId('task-detail').getByRole('button', { name: '通过' }).click()
  await expect(page.getByLabel('通过理由')).toHaveValue(/人确认：.*仍要通过。/)
  await page.screenshot({
    path: 'docs/evidence/2026-12-03-m10-auto-acceptance/playwright-02-sensitive-redline.png',
    fullPage: true,
  })
})

test('自动验收关闭时任务停在待验收并显示原因', async ({ page }) => {
  await page.routeWebSocket('**/ws', wsRecorder([]))
  const reviewTask = task({ id: 't1', title: '待验收任务', status: 'review' })
  await mockWorkspace(page, {
    nodes: [agentNode('a1', 420, 80)],
    tasks: [reviewTask],
    taskDetail: sceneDetail(),
    reviewDetail: {
      autoDecision: {
        ...humanDecision,
        gate: 'prefilter',
        reasons: ['auto_acceptance_off'],
      },
    },
  })

  await page.goto('/?workspace=w1')
  await page.getByRole('button', { name: '任务', exact: true }).click()

  const board = page.getByTestId('task-board-overlay')
  await expect(board.getByText('待验收任务')).toBeVisible()
  await expect(board.getByText('自动通过')).toHaveCount(0)
  await board.getByText('待验收任务').click()
  await expect(page.getByText('自动验收未开启')).toBeVisible()
  await page.screenshot({
    path: 'docs/evidence/2026-12-03-m10-auto-acceptance/playwright-03-auto-acceptance-off.png',
    fullPage: true,
  })
})

test('汇报里的自动通过记录可撤回并发送 task.reopen', async ({ page }) => {
  const commands: Array<{ type?: string; payload?: unknown }> = []
  await page.routeWebSocket('**/ws', wsRecorder(commands))
  await mockWorkspace(page, {
    nodes: [agentNode('a1', 420, 80)],
    tasks: [],
    taskDetail: sceneDetail(),
  })
  await page.route(/\/api\/supervisor\/status/, (route) =>
    route.fulfill({ json: { configured: true, mode: 'explicit', policyVersion: 'p1' } }),
  )
  await page.route(/\/api\/supervisor\/messages/, (route) => {
    return route.fulfill({
      json: {
        threadId: 'th1',
        messages: [
          {
            id: 'm-digest',
            threadId: 'th1',
            role: 'assistant',
            content: '本轮汇报 · 12/03 10:00',
            toolCalls: [],
            decision: null,
            meta: {
              contextNodeIds: [],
              targetNodeId: null,
              deliveryId: null,
              stageKey: null,
              digest: {
                noticeId: 'n1',
                trigger: 'manual',
                generatedAt: 1,
                items: [],
                autoAccepted: [
                  {
                    taskId: 't2',
                    title: '低风险任务',
                    reviewId: 'r2',
                    decidedAt: 1,
                    reasonSummary: '全部闸门通过',
                  },
                ],
              },
            },
            status: 'ok',
            error: null,
            createdAt: 2,
          },
        ],
      },
    })
  })

  await page.goto('/?workspace=w1')
  await expect(page.getByText('低风险任务')).toBeVisible()
  await expect(page.getByText('全部闸门通过')).toBeVisible()
  await page.getByRole('button', { name: '撤回' }).click()

  await expect
    .poll(() => commands.find((command) => command.type === 'task.reopen')?.payload)
    .toMatchObject({ taskId: 't2' })
  await expect(page.getByRole('button', { name: '已撤回' })).toBeDisabled()
  await page.screenshot({
    path: 'docs/evidence/2026-12-03-m10-auto-acceptance/playwright-04-digest-revoke.png',
    fullPage: true,
  })
})
