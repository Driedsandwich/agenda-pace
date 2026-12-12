import assert from 'node:assert/strict'
import test from 'node:test'
import { OsEventTypeList } from '@evenrealities/even_hub_sdk'
import { listenForInput } from '../src/input.ts'

function fakeInput() {
  const calls = []
  const actions = []
  const tasks = []
  let receive
  const bridge = {
    onEvenHubEvent(callback) {
      receive = callback
      return () => {}
    },
    async shutDownPageContainer(mode) {
      calls.push(mode)
      return true
    },
  }
  listenForInput(bridge, action => actions.push(action), task => tasks.push(task))
  return {
    receive: event => receive(event),
    calls,
    actions,
    async flush() {
      for (const task of tasks.splice(0)) await task()
    },
  }
}

test('root handler requests exit once per double tap in all three envelopes', async (t) => {
  const log = t.mock.method(console, 'log', () => {})
  const input = fakeInput()
  for (const [i, envelope] of ['sysEvent', 'textEvent', 'listEvent'].entries()) {
    // An omitted CLICK in a second envelope must not outrank any double tap.
    input.receive({ [envelope === 'sysEvent' ? 'textEvent' : 'sysEvent']: {}, [envelope]: {
      eventType: OsEventTypeList.DOUBLE_CLICK_EVENT,
    } })
    await input.flush()
    assert.equal(input.calls.length, i + 1, envelope)
  }

  assert.deepEqual(input.calls, [1, 1, 1])
  assert.deepEqual(input.actions, [])
  assert.deepEqual(log.mock.calls.map(call => call.arguments), Array(3).fill(['exit-confirm']))
})

test('omitted zero is a click only inside a present envelope', async () => {
  const input = fakeInput()
  input.receive({})
  input.receive({ audioEvent: { audioPcm: new Uint8Array() } })
  input.receive({ listEvent: {} })
  input.receive({ sysEvent: {} })
  input.receive({ textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } })
  input.receive({ textEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } })
  await input.flush()
  assert.deepEqual(input.calls, [])
  assert.deepEqual(input.actions, [
    { kind: 'select', index: 0 }, { kind: 'tap' }, { kind: 'scroll', step: 1 }, { kind: 'scroll', step: -1 },
  ])
})
