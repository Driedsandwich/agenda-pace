import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'
import type { Item, Plan } from './pace.ts'
import { isDuration, isEndBy, isPlanList, MAX_PLANS } from './plans.ts'

type StorageBridge = Partial<Pick<EvenAppBridge, 'getLocalStorage' | 'setLocalStorage'>>
const PLANS_KEY = 'plans'
const BIG_TIMER_KEY = 'bigTimerView'

async function readSetting(key: string, bridge?: StorageBridge): Promise<string | null> {
  return typeof bridge?.getLocalStorage === 'function'
    ? bridge.getLocalStorage(key)
    : window.localStorage.getItem(key)
}

export async function loadPlans(bridge?: StorageBridge): Promise<Plan[] | undefined> {
  const raw = await readSetting(PLANS_KEY, bridge)
  if (!raw) return undefined

  const decoded: unknown = JSON.parse(raw)
  if (!isPlanList(decoded)) throw new Error('Invalid saved plans')
  return decoded
}

async function writeSetting(key: string, value: string, bridge?: StorageBridge): Promise<void> {
  if (typeof bridge?.setLocalStorage === 'function') {
    if (!await bridge.setLocalStorage(key, value)) throw new Error('Bridge rejected the save')
    if (typeof bridge.getLocalStorage === 'function' && await bridge.getLocalStorage(key) !== value) {
      throw new Error('Saved value differs from the submitted value')
    }
  } else {
    window.localStorage.setItem(key, value)
    if (window.localStorage.getItem(key) !== value) throw new Error('Could not confirm the save')
  }
}

export function savePlans(plans: Plan[], bridge?: StorageBridge): Promise<void> {
  return writeSetting(PLANS_KEY, JSON.stringify(plans), bridge)
}

export async function loadBigTimerView(bridge?: StorageBridge): Promise<boolean> {
  return await readSetting(BIG_TIMER_KEY, bridge) === 'true'
}

export function saveBigTimerView(enabled: boolean, bridge?: StorageBridge): Promise<void> {
  return writeSetting(BIG_TIMER_KEY, String(enabled), bridge)
}

function get<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

export function mountSettings(
  commit: (update: (plans: Plan[]) => Plan[]) => Promise<void>,
  commitBigTimerView: (enabled: boolean) => Promise<void>,
) {
  const picker = get<HTMLElement>('plan-picker')
  const list = get<HTMLUListElement>('plans')
  const empty = get<HTMLElement>('empty-plans')
  const add = get<HTMLButtonElement>('new-plan')
  const form = get<HTMLFormElement>('editor')
  const fields = get<HTMLFieldSetElement>('edit-fields')
  const title = get<HTMLInputElement>('plan-title')
  const endBy = get<HTMLInputElement>('end-by')
  const rows = get<HTMLElement>('items')
  const rowTemplate = get<HTMLTemplateElement>('item-row')
  const removePlan = get<HTMLButtonElement>('delete-plan')
  const status = get<HTMLElement>('status')
  const bigTimer = get<HTMLInputElement>('big-timer')
  const viewStatus = get<HTMLElement>('view-status')
  let editingId: string | undefined
  let saving = false

  function updateRemoveButtons() {
    rows.querySelectorAll<HTMLButtonElement>('.remove-item').forEach((button, index) => {
      button.disabled = rows.children.length <= 1
      button.setAttribute('aria-label', `Remove item ${index + 1}`)
    })
  }

  function addRow(item: Item, focus = false) {
    const row = rowTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement
    const name = row.querySelector<HTMLInputElement>('.item-name')!
    const minutes = row.querySelector<HTMLInputElement>('.item-minutes')!
    name.value = item.name
    minutes.value = String(item.minutes)
    row.querySelector<HTMLButtonElement>('.remove-item')!.onclick = () => {
      const neighbor = row.nextElementSibling ?? row.previousElementSibling
      row.remove()
      updateRemoveButtons()
      neighbor?.querySelector<HTMLInputElement>('.item-name')?.focus()
    }
    rows.append(row)
    updateRemoveButtons()
    if (focus) name.focus()
  }

  function open(plan?: Plan) {
    editingId = plan?.id
    get('editor-heading').textContent = plan ? 'Edit plan' : 'New plan'
    title.value = plan?.title ?? ''
    endBy.value = plan?.endBy ?? ''
    rows.replaceChildren()
    for (const item of plan?.items ?? [{ name: '', minutes: 5 }]) addRow(item)
    removePlan.hidden = !plan
    status.textContent = ''
    picker.hidden = true
    form.hidden = false
    title.focus()
  }

  function close() {
    form.hidden = true
    picker.hidden = false
    if (!add.disabled) add.focus()
    else list.querySelector('button')?.focus()
  }

  function setPlans(plans: Plan[]) {
    add.disabled = plans.length >= MAX_PLANS
    add.textContent = add.disabled ? '20-plan limit' : 'Add plan'
    empty.hidden = plans.length > 0
    list.replaceChildren(...plans.map(plan => {
      const li = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'plan-button'
      button.onclick = () => open(plan)

      const details = document.createElement('span')
      const name = document.createElement('span')
      name.className = 'plan-title'
      name.textContent = plan.title
      const meta = document.createElement('span')
      meta.className = 'muted'
      const total = plan.items.reduce((sum, item) => sum + item.minutes, 0)
      meta.textContent = plan.endBy ? `${total} min · ends ${plan.endBy}` : `${total} min`
      details.append(name, meta)
      const edit = document.createElement('span')
      edit.textContent = 'Edit'
      button.append(details, edit)
      li.append(button)
      return li
    }))
  }

  async function submit(update: (plans: Plan[]) => Plan[]) {
    if (saving) return
    saving = true
    fields.disabled = true
    status.textContent = 'Saving…'
    try {
      await commit(update)
      close()
      status.textContent = 'Saved'
    } catch (error) {
      console.error('Could not save plans', error)
      status.textContent = 'Could not save plans. Try again.'
    } finally {
      fields.disabled = false
      saving = false
    }
  }

  bigTimer.onchange = async () => {
    const enabled = bigTimer.checked
    bigTimer.disabled = true
    viewStatus.textContent = ''
    try {
      await commitBigTimerView(enabled)
    } catch (error) {
      console.error('Could not save the timer view', error)
      bigTimer.checked = !enabled
      viewStatus.textContent = 'Could not save the timer view. Try again.'
    } finally {
      bigTimer.disabled = false
    }
  }
  add.onclick = () => open()
  get<HTMLButtonElement>('add-item').onclick = () => addRow({ name: '', minutes: 5 }, true)
  get<HTMLButtonElement>('cancel-edit').onclick = close
  removePlan.onclick = () => {
    const id = editingId
    void submit(plans => plans.filter(plan => plan.id !== id))
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    const name = title.value.trim()
    const end = endBy.value
    const items = Array.from(rows.children, row => ({
      name: row.querySelector<HTMLInputElement>('.item-name')!.value.trim(),
      minutes: row.querySelector<HTMLInputElement>('.item-minutes')!.valueAsNumber,
    }))
    if (!name || (end && !isEndBy(end)) || items.some(item => !item.name || !isDuration(item.minutes))) {
      status.textContent = 'Enter a title, item names, and whole minutes of at least 1.'
      return
    }

    const id = editingId ?? crypto.randomUUID?.() ?? Date.now().toString(36)
    const plan: Plan = { id, title: name, items, ...(end ? { endBy: end } : {}) }
    void submit(plans => {
      const next = plans.some(saved => saved.id === id)
        ? plans.map(saved => saved.id === id ? plan : saved)
        : [...plans, plan]
      if (!isPlanList(next)) throw new Error('Invalid plan list')
      return next
    })
  }

  return {
    setPlans,
    setStatus: (message: string) => { status.textContent = message },
    setBigTimerView: (enabled: boolean) => {
      bigTimer.checked = enabled
      bigTimer.disabled = false
    },
  }
}

const RUN_KEY = 'run'

export interface SavedRun {
  plan: Plan
  run: { planId: string; startedAt: number; itemIndex: number; itemStartedAt: number[]; finishedAt?: number }
}

function isSavedRun(value: unknown): value is SavedRun {
  if (!value || typeof value !== 'object') return false
  const { plan, run } = value as Partial<SavedRun>
  if (!isPlanList([plan]) || !run || typeof run !== 'object') return false
  return typeof run.planId === 'string'
    && Number.isFinite(run.startedAt)
    && Number.isInteger(run.itemIndex)
    && run.itemIndex >= 0
    && run.itemIndex < (plan as Plan).items.length
    && Array.isArray(run.itemStartedAt)
    && run.itemStartedAt.every(Number.isFinite)
    && (run.finishedAt === undefined || Number.isFinite(run.finishedAt))
}

/** A run left behind (glasses taken off, app closed) is dropped this long after its planned finish. */
export const STALE_AFTER_FINISH = 60 * 60_000

/** The running plan, kept in the Even App storage so a reloaded WebView continues the same run. */
export async function loadRun(bridge?: StorageBridge, now = Date.now()): Promise<SavedRun | undefined> {
  const raw = await readSetting(RUN_KEY, bridge)
  if (!raw) return undefined
  const decoded: unknown = JSON.parse(raw)
  if (!isSavedRun(decoded) || decoded.run.finishedAt !== undefined) return undefined
  const plannedMinutes = decoded.plan.items.reduce((sum, item) => sum + item.minutes, 0)
  const plannedFinish = decoded.run.startedAt + plannedMinutes * 60_000
  return now - plannedFinish > STALE_AFTER_FINISH ? undefined : decoded
}

export function saveRun(saved: SavedRun | null, bridge?: StorageBridge): Promise<void> {
  return writeSetting(RUN_KEY, saved ? JSON.stringify(saved) : '', bridge)
}
