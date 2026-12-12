import assert from 'node:assert/strict'
import test from 'node:test'
import { validateEvenHubPageContainer } from '@evenrealities/even_hub_sdk'
import { measureTextWrap } from '@evenrealities/pretext'
import { planListPage, runPage, viewsFor } from '../src/glasses.ts'
import { advanceRun, MINUTE, startRun } from '../src/pace.ts'
import { starterPlans } from '../src/plans.ts'

const plan = starterPlans[0]
const start = new Date(2026, 11, 12, 10, 21).getTime()

function content(page, name) {
  return page.payload.textObject.find(box => box.containerName === name)?.content
}

function validate({ payload }) {
  const boxes = [...(payload.textObject ?? []), ...(payload.listObject ?? [])]
  assert.equal(boxes.length, payload.containerTotalNum)
  assert.ok(boxes.length <= 8)
  assert.equal(boxes.filter(box => box.isEventCapture === 1).length, 1)
  assert.equal(new Set(boxes.map(box => box.containerID)).size, boxes.length)
  assert.equal(new Set(boxes.map(box => box.containerName)).size, boxes.length)
  for (const box of boxes) {
    assert.ok(box.xPosition >= 0 && box.xPosition + box.width <= 576)
    assert.ok(box.yPosition >= 0 && box.yPosition + box.height <= 288)
    assert.ok(box.containerName.length <= 16)
    if ('content' in box) {
      assert.ok(box.content.length <= 1000)
      const inset = 2 * (box.paddingLength + box.borderWidth)
      const measured = measureTextWrap(box.content, box.width - inset)
      assert.equal(measured.lineCount, box.content.split('\n').length, box.containerName)
      assert.ok(measured.height <= box.height - inset, box.containerName)
    }
    if ('itemContainer' in box) {
      assert.ok(box.itemContainer.itemCount >= 1 && box.itemContainer.itemCount <= 20)
      assert.ok(box.itemContainer.itemName.every(name => name.length <= 64))
    }
  }
  assert.equal(validateEvenHubPageContainer(payload).valid, true)
}

test('the initial screen has the three sample plans and also handles an empty saved list', () => {
  const first = planListPage(starterPlans)
  validate(first)
  assert.deepEqual(first.payload.listObject[0].itemContainer.itemName, ['Meeting 30 min', 'Talk 15 min', 'Morning'])
  validate(planListPage([]))
})

test('B shows On time and a single-line item countdown', () => {
  const page = runPage(plan, startRun(plan, start), 0, 'B', start + 2000)
  validate(page)
  assert.equal(content(page, 'rowsTitle'), '▶ Check-in · 02:58 left')
  assert.equal(content(page, 'status'), 'On time · ends 10:51 · 1/4 · tap: next')
  assert.equal(content(page, 'rowMinutes'), '3 min\n10 min\n12 min\n5 min')
})

test('B shows ahead with the original end and item budgets', () => {
  const now = start + 2 * MINUTE
  const run = advanceRun(plan, startRun(plan, start), now)
  const page = runPage(plan, run, 0, 'B', now)
  assert.equal(content(page, 'status'), '1 min ahead · ends 10:51 · 2/4 · tap: next')
  assert.equal(content(page, 'rowMinutes'), '3 min\n10 min\n12 min\n5 min')
})

test('B shows behind with the estimated finish while the item still has time left', () => {
  const fixed = { ...plan, endBy: '10:51' }
  const began = start + 3 * MINUTE
  const page = runPage(fixed, startRun(fixed, began), 0, 'B', began + 2000)
  validate(page)
  assert.equal(content(page, 'rowsTitle'), '▶ Check-in · 02:58 left')
  assert.equal(content(page, 'status'), '3 min behind · est. 10:54 · 1/4 · tap: next')
})

test('B shows the current overrun and A retains its separate timer', () => {
  const run = startRun(plan, start)
  const now = start + 3 * MINUTE + 45_000
  const agenda = runPage(plan, run, 0, 'B', now)
  assert.equal(content(agenda, 'rowsTitle'), '▶ Check-in · +0:45 over')
  assert.equal(content(agenda, 'status'), '1 min behind · est. 10:51 · 1/4 · tap: next')
  const timer = runPage(plan, run, 0, 'A', now)
  validate(timer)
  assert.equal(content(timer, 'current'), 'Check-in')
  assert.equal(content(timer, 'countdown'), '+0:45 over')
  validate(runPage(plan, run, 1, 'A', now))
})

test('B shows redistributed minutes only on later items when behind', () => {
  const run = startRun(plan, start)
  const almostLate = runPage(plan, run, 0, 'B', start + 3 * MINUTE + 29_999)
  assert.equal(content(almostLate, 'rowMinutes'), '3 min\n10 min\n12 min\n5 min')
  const now = start + 8 * MINUTE
  const late = runPage(plan, run, 0, 'B', now)
  assert.equal(content(late, 'rowMinutes'), '3 min\n10→8 min\n12→10 min\n5→4 min')
  const advanced = runPage(plan, advanceRun(plan, run, now), 0, 'B', now)
  assert.equal(content(advanced, 'rowMinutes'), '3 min\n10 min\n12→8 min\n5→4 min')
})

test('B fits long item names in the header and list, retaining the countdown', () => {
  const long = { ...plan, items: [{ name: '議題'.repeat(32), minutes: 3 }, ...plan.items.slice(1)] }
  const page = runPage(long, startRun(long, start), 0, 'B', start + 2000)
  validate(page)
  assert.match(content(page, 'rowsTitle'), /^▶ 議題.*… · 02:58 left$/)
  assert.match(content(page, 'rowNames').split('\n')[0], /^▶ 議題.*…$/)
})

test('B keeps item 8 visible in a six-row window of ten items and marks hidden rows', () => {
  const long = { ...plan, items: Array.from({ length: 10 }, (_, i) => ({ name: `Item ${i + 1}`, minutes: 2 })) }
  let run = startRun(long, start)
  const first = runPage(long, run, 0, 'B', start)
  validate(first)
  assert.equal(content(first, 'moreAbove'), undefined)
  assert.equal(content(first, 'moreBelow'), '↓')

  for (let i = 1; i <= 7; i++) run = advanceRun(long, run, start + i * 2 * MINUTE)
  const now = start + 14 * MINUTE
  const page = runPage(long, run, 0, 'B', now)
  validate(page)
  assert.equal(content(page, 'rowNames'), 'Item 5\nItem 6\nItem 7\n▶ Item 8\nItem 9\nItem 10')
  assert.equal(content(page, 'moreAbove'), '↑')
  assert.equal(content(page, 'moreBelow'), undefined)
  assert.equal(content(page, 'rowsTitle'), '▶ Item 8 · 02:00 left')
  assert.deepEqual(viewsFor(long, run, 'B').map(view => view.kind), ['agenda', 'remaining', 'agenda'])
  for (const index of [1, 2]) validate(runPage(long, run, index, 'B', now))
})

test('the status line says what a tap does, and says finish on the last item', () => {
  const plan = { id: 'p', name: 'P', items: [{ name: 'A', minutes: 1 }, { name: 'B', minutes: 1 }] }
  const last = { planId: 'p', startedAt: 0, itemIndex: 1, itemStartedAt: [0, 60_000] }
  const page = runPage(plan, last, 0, 'B', 60_000)
  assert.match(content(page, 'status'), /2\/2 · tap: finish$/)
})
