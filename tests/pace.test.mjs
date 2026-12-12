import assert from 'node:assert/strict'
import test from 'node:test'
import {
  advanceRun, calculatePace, formatCountdown, formatDifference, formatDone, formatEnd,
  MINUTE, startRun,
} from '../src/pace.ts'

const at = (hours, minutes) => new Date(2026, 11, 12, hours, minutes).getTime()
const start = at(10, 0)
const plan = {
  id: 'test', title: 'Test',
  items: [{ name: 'One', minutes: 5 }, { name: 'Two', minutes: 10 }, { name: 'Three', minutes: 15 }],
}

test('on schedule: elapsed time reduces both the current item and time to the target', () => {
  const pace = calculatePace(plan, startRun(plan, start), at(10, 3))
  assert.equal(pace.end, at(10, 30))
  assert.equal(pace.remaining, 2 * MINUTE)
  assert.equal(pace.difference, 0)
  assert.equal(pace.redistributed, null)
})

test('late: shrink only the items after the current one, rounding their minutes', () => {
  const run = advanceRun(plan, startRun(plan, start), at(10, 8))
  const pace = calculatePace(plan, run, at(10, 10))
  assert.deepEqual(run.itemStartedAt, [start, at(10, 8)])
  assert.equal(pace.remaining, 8 * MINUTE)
  assert.equal(pace.difference, -3 * MINUTE)
  assert.equal(pace.estimatedEnd, at(10, 33))
  assert.deepEqual(pace.redistributed, [12])
  assert.equal(plan.items[2].minutes, 15)
})

test('ahead: closing an item early keeps the future budgets as planned', () => {
  const run = advanceRun(plan, startRun(plan, start), at(10, 2))
  const pace = calculatePace(plan, run, at(10, 4))
  assert.equal(pace.difference, 3 * MINUTE)
  assert.equal(pace.redistributed, null)
})

test('endBy is local on the start date, even if already past', () => {
  const fixed = { ...plan, endBy: '09:58' }
  const pace = calculatePace(fixed, startRun(fixed, start), start)
  assert.equal(pace.end, at(9, 58))
  assert.equal(pace.difference, -32 * MINUTE)
  assert.deepEqual(pace.redistributed, [1, 1])
})

test('the overrun is negative but contributes zero remaining minutes to the estimate', () => {
  const pace = calculatePace(plan, startRun(plan, start), at(10, 7))
  assert.equal(pace.remaining, -2 * MINUTE)
  assert.equal(pace.difference, -2 * MINUTE)
  assert.equal(pace.estimatedEnd, at(10, 32))
  assert.deepEqual(pace.redistributed, [9, 14])
})

test('the final tap finishes the run and its result stays fixed', () => {
  let run = startRun(plan, start)
  for (const now of [at(10, 5), at(10, 15), at(10, 28)]) run = advanceRun(plan, run, now)
  const pace = calculatePace(plan, run, at(12, 0))
  assert.equal(run.itemIndex, 3)
  assert.equal(run.finishedAt, at(10, 28))
  assert.equal(advanceRun(plan, run, at(12, 1)), run)
  assert.equal(pace.current, undefined)
  assert.equal(pace.remaining, 0)
  assert.deepEqual(pace.later, [])
  assert.equal(pace.difference, 2 * MINUTE)
  assert.equal(formatDone(run.finishedAt, pace.difference), 'Done 10:28 · 2 min ahead')
})

test('redistribution keeps each later item at one minute even with no time left', () => {
  const pace = calculatePace(plan, startRun(plan, start), at(10, 30))
  assert.deepEqual(pace.redistributed, [1, 1])
})

test('a run spanning midnight retains the date of its established target', () => {
  const fixed = { ...plan, endBy: '23:58' }
  const run = startRun(fixed, at(23, 45))
  const pace = calculatePace(fixed, run, new Date(2026, 11, 13, 0, 1).getTime())
  assert.equal(pace.end, at(23, 58))
  assert.equal(pace.difference, -28 * MINUTE)
})

test('countdown shows overruns with a plus sign and end times use the local clock', () => {
  assert.equal(formatCountdown(65_000), '01:05')
  assert.equal(formatCountdown(0), '00:00')
  assert.equal(formatCountdown(-45_000), '+0:45 over')
  assert.equal(formatCountdown(-65_000), '+1:05 over')
  assert.equal(formatEnd(at(10, 30)), 'ends 10:30')
})

test('pace uses a strict 30-second threshold and rounds minutes in both directions', () => {
  for (const gap of [-29_999, 0, 29_999]) assert.equal(formatDifference(gap), 'On time')
  assert.equal(formatDifference(30_000), '1 min ahead')
  assert.equal(formatDifference(-30_000), '1 min behind')
  assert.equal(formatDifference(89_999), '1 min ahead')
  assert.equal(formatDifference(90_000), '2 min ahead')
  assert.equal(formatDifference(-150_000), '3 min behind')
})
