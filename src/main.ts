import {
  CreateStartUpPageContainer, StartUpPageCreateResult, TextContainerUpgrade,
  waitForEvenAppBridge, type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { backgroundState, type SnapshotHost } from './background.ts'
import { planListPage, runPage, viewsFor, type Layout } from './glasses.ts'
import { listenForInput, type Action } from './input.ts'
import { advanceRun, startRun, type Plan, type Run } from './pace.ts'
import { isPlanList, starterPlans } from './plans.ts'
import { loadBigTimerView, loadPlans, loadRun, mountSettings, saveBigTimerView, savePlans, saveRun } from './settings.ts'

type Session = { run: Run; plan: Plan; view: number }
type HostWindow = Window & SnapshotHost & { flutter_inappwebview?: { callHandler?: unknown } }

const host = window as HostWindow
const parameter = new URLSearchParams(window.location.search).get('layout')
let layout: Layout = 'B'
const glassesStatus = document.getElementById('glasses-status')!
let plans = starterPlans
let plansRestored = false
let session: Session | null = null
let bridge: EvenAppBridge | undefined
let pageStarted = false
let ended = false
let rendered: ReturnType<typeof runPage> | undefined
let queue: Promise<unknown> = Promise.resolve()

const { setBackgroundState, onBackgroundRestore } = backgroundState(host)
setBackgroundState('run', () => ({ session }))
setBackgroundState('plans', () => ({ plans }))
onBackgroundRestore('run', (saved) => {
  if ('session' in saved) session = (saved as { session: Session | null }).session ?? null
  if (pageStarted) {
    rendered = undefined
    send(render)
  }
})
onBackgroundRestore('plans', (saved) => {
  if (!isPlanList(saved.plans)) return
  plans = saved.plans
  plansRestored = true
  settings.setPlans(plans)
  if (pageStarted && !session) {
    rendered = undefined
    send(render)
  }
})

function serialized<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task)
  queue = result.catch(() => {})
  return result
}

function send(task: () => Promise<unknown>) {
  void serialized(task).catch(error => {
    console.error(`Glasses update failed: ${error instanceof Error ? error.message : String(error)}`)
    // Resynchronise: the next render rebuilds the whole page instead of patching text that may not have arrived.
    rendered = undefined
    glassesStatus.textContent = 'Could not update the glasses.'
  })
}

async function timed<T>(task: Promise<T>): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Even App bridge timed out')), 5000)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

const settings = mountSettings(update => serialized(async () => {
  const next = update(plans)
  await timed(savePlans(next, bridge))
  plans = next
  settings.setPlans(plans)

  if (!session && pageStarted) {
    rendered = undefined
    send(render)
  }
}), enabled => serialized(async () => {
  await timed(saveBigTimerView(enabled, bridge))
  layout = enabled ? 'A' : 'B'
  if (session) {
    session.view = 0
    send(render)
  }
}))

function page(now = Date.now()) {
  return session ? runPage(session.plan, session.run, session.view, layout, now) : planListPage(plans)
}

async function render() {
  if (!bridge || !pageStarted || ended) return
  const next = page()

  if (next.key !== rendered?.key) {
    if (!await timed(bridge.rebuildPageContainer(next.payload))) throw new Error('Page rebuild rejected')
    rendered = next
  } else {
    const shown = rendered.payload.textObject ?? []
    for (const text of next.payload.textObject ?? []) {
      const previous = shown.find(container => container.containerID === text.containerID)
      if (text.content === previous?.content) continue
      const { containerID, containerName, content } = text
      const upgrade = new TextContainerUpgrade({ containerID, containerName, content, contentOffset: 0, contentLength: 0 })
      if (!await timed(bridge.textContainerUpgrade(upgrade))) throw new Error('Text update rejected')
      if (previous) previous.content = content
    }
  }
  glassesStatus.textContent = ''
}

async function act(action: Action, now: number) {
  if (ended) return
  if (action.kind === 'scroll') {
    if (!session || session.run.finishedAt !== undefined) return
    const count = viewsFor(session.plan, session.run, layout).length
    session.view = (session.view + action.step + count) % count
  } else if (action.kind === 'select') {
    if (session || !Number.isInteger(action.index)) return
    const plan = plans[action.index]
    if (!plan) return
    session = { run: startRun(plan, now), plan, view: 0 }
  } else if (action.kind === 'tap') {
    if (!session) return
    if (session.run.finishedAt !== undefined) {
      session = null
    } else {
      session.run = advanceRun(session.plan, session.run, now)
      session.view = 0
    }
  }
  await render()
  if (action.kind !== 'scroll') {
    // A finished run is saved with its finish time (loadRun skips it) rather than as an empty value,
    // so a reload never brings a finished run back even if the bridge treats an empty value specially.
    const saved = session ? { plan: session.plan, run: session.run } : null
    // Saving is separate from drawing: a failed save must not force a page rebuild.
    void serialized(() => timed(saveRun(saved, bridge))).catch(error => {
      console.error(`Could not save the running plan: ${error instanceof Error ? error.message : String(error)}`)
    })
  }
}

async function boot() {
  const available = await waitForEvenAppBridge()
  if (typeof host.flutter_inappwebview?.callHandler === 'function') bridge = available

  try {
    const storedPlans = await timed(loadPlans(bridge))
    if (!plansRestored && storedPlans !== undefined) plans = storedPlans
    settings.setStatus('')
  } catch (error) {
    console.error('Could not load plans', error)
    settings.setStatus('Could not load saved plans.')
  }
  settings.setPlans(plans)

  try {
    if (await timed(loadBigTimerView(bridge))) layout = 'A'
  } catch (error) {
    console.error('Could not load the timer view', error)
  }
  if (parameter === 'A' || parameter === 'B') layout = parameter

  try {
    const savedRun = session ? undefined : await timed(loadRun(bridge))
    if (savedRun && !session) session = { plan: savedRun.plan, run: savedRun.run, view: 0 }
  } catch (error) {
    console.error('Could not load the running plan', error)
  }
  settings.setBigTimerView(layout === 'A')
  if (!bridge) return

  const plansAtStartup = plans
  const first = page()
  let startupError: unknown
  try {
    const result = await timed(bridge.createStartUpPageContainer(new CreateStartUpPageContainer(first.payload)))
    if (result !== StartUpPageCreateResult.success) throw new Error(`Page creation failed (${result})`)
    rendered = first
  } catch (error) {
    startupError = error
  }
  if (startupError) {
    // A reloaded WebView finds the glasses page already created: take it over with a rebuild instead.
    try {
      if (await timed(bridge.rebuildPageContainer(first.payload))) {
        rendered = first
        startupError = undefined
      }
    } catch (error) {
      console.error('Could not rebuild the glasses page', error)
    }
  }
  pageStarted = true

  let tickQueued = false
  let tickStartedAt = 0
  const timer = setInterval(() => {
    if (tickQueued && Date.now() - tickStartedAt > 8000) {
      // A bridge call never settled: release the queue so the countdown keeps moving, and rebuild the page.
      console.error('Glasses update stalled; rebuilding the page')
      queue = Promise.resolve()
      rendered = undefined
      tickQueued = false
    }
    if (!session || session.run.finishedAt !== undefined || tickQueued) return
    tickQueued = true
    tickStartedAt = Date.now()
    send(async () => {
      try {
        await render()
      } finally {
        tickQueued = false
      }
    })
  }, 1000)

  function stop() {
    ended = true
    clearInterval(timer)
    unsubscribe()
    window.removeEventListener('pagehide', onPageHide)
  }

  function onPageHide(event: PageTransitionEvent) {
    if (!event.persisted) stop()
  }

  const unsubscribe = listenForInput(bridge, action => {
    if (action.kind === 'exit') {
      stop()
      return
    }
    const now = Date.now()
    send(() => act(action, now))
  }, task => send(() => timed(task())))

  if (startupError) {
    console.error('Could not create the glasses page', startupError)
    glassesStatus.textContent = 'Could not open the glasses page.'
  } else {
    if (!session && plans !== plansAtStartup) rendered = undefined
    send(render)
  }

  window.addEventListener('pagehide', onPageHide)
}

void serialized(boot).catch(error => {
  console.error('Agenda Pace startup failed', error)
  settings.setPlans(plans)
  settings.setStatus('Could not connect to Even App.')
})
