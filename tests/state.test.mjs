import assert from 'node:assert/strict'
import test from 'node:test'
import { backgroundState } from '../src/background.ts'
import { starterPlans } from '../src/plans.ts'
import { loadBigTimerView, loadPlans, loadRun, saveBigTimerView, savePlans, saveRun } from '../src/settings.ts'

test('host snapshot serializes run and plans and replays them in a fresh WebView', () => {
  const host = {}
  const run = { planId: 'meeting', startedAt: 5, itemIndex: 1, itemStartedAt: [5, 18] }
  const { setBackgroundState } = backgroundState(host)
  setBackgroundState('run', () => ({ session: { run, plan: starterPlans[0], view: 1 } }))
  setBackgroundState('plans', () => ({ plans: starterPlans }))

  const headless = {}
  const { onBackgroundRestore } = backgroundState(headless)
  const restored = {}
  onBackgroundRestore('run', ({ session }) => { restored.session = session })
  onBackgroundRestore('plans', ({ plans }) => { restored.plans = plans })

  const snapshot = host.__getStateSnapshot()
  run.itemIndex = 2
  headless.__restoreState(snapshot)
  assert.deepEqual(restored.session.run, { ...run, itemIndex: 1 })
  assert.equal(restored.session.view, 1)
  assert.deepEqual(restored.plans, starterPlans)
})

test('saving verifies the bridge write and preserves an intentionally empty plan list', async () => {
  let stored = ''
  const bridge = {
    async getLocalStorage(key) { assert.equal(key, 'plans'); return stored },
    async setLocalStorage(key, value) { assert.equal(key, 'plans'); stored = value; return true },
  }
  assert.equal(await loadPlans(bridge), undefined)
  await savePlans([], bridge)
  assert.deepEqual(await loadPlans(bridge), [])
})

test('a failed SDK save or unequal readback is reported to the caller', async () => {
  await assert.rejects(savePlans(starterPlans, { setLocalStorage: async () => false }), /rejected/)
  await assert.rejects(savePlans(starterPlans, {
    setLocalStorage: async () => true,
    getLocalStorage: async () => '',
  }), /differ/)
})

test('Big timer view starts off and persists separately from saved plans', async () => {
  const stored = new Map()
  const bridge = {
    async getLocalStorage(key) { return stored.get(key) ?? '' },
    async setLocalStorage(key, value) { stored.set(key, value); return true },
  }
  assert.equal(await loadBigTimerView(bridge), false)
  await savePlans(starterPlans, bridge)
  await saveBigTimerView(true, bridge)
  assert.equal(await loadBigTimerView(bridge), true)
  assert.deepEqual(await loadPlans(bridge), starterPlans)
  await saveBigTimerView(false, bridge)
  assert.equal(await loadBigTimerView(bridge), false)
})

test('a running plan is saved to Even App storage and read back; finished or cleared runs are not', async () => {
  const store = new Map()
  const bridge = {
    async setLocalStorage(key, value) { store.set(key, value); return true },
    async getLocalStorage(key) { return store.get(key) ?? '' },
  }
  const plan = starterPlans[1]
  const run = { planId: plan.id, startedAt: 1000, itemIndex: 2, itemStartedAt: [1000, 2000, 3000] }
  const soon = 5000
  await saveRun({ plan, run }, bridge)
  assert.deepEqual(await loadRun(bridge, soon), { plan, run })

  await saveRun({ plan, run: { ...run, finishedAt: 9000 } }, bridge)
  assert.equal(await loadRun(bridge, soon), undefined)

  await saveRun(null, bridge)
  assert.equal(await loadRun(bridge, soon), undefined)

  store.set('run', JSON.stringify({ plan, run: { ...run, itemIndex: 99 } }))
  assert.equal(await loadRun(bridge, soon), undefined)
})

test('a run left behind long after its planned finish is not restored', async () => {
  const store = new Map()
  const bridge = {
    async setLocalStorage(key, value) { store.set(key, value); return true },
    async getLocalStorage(key) { return store.get(key) ?? '' },
  }
  const plan = starterPlans[1]
  const minutes = plan.items.reduce((sum, item) => sum + item.minutes, 0)
  const run = { planId: plan.id, startedAt: 0, itemIndex: 0, itemStartedAt: [0] }
  await saveRun({ plan, run }, bridge)
  const finish = minutes * 60_000
  assert.deepEqual(await loadRun(bridge, finish + 59 * 60_000), { plan, run })
  assert.equal(await loadRun(bridge, finish + 61 * 60_000), undefined)
})
