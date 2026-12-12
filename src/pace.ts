export interface Item {
  name: string
  minutes: number
}

export interface Plan {
  id: string
  title: string
  endBy?: string
  items: Item[]
}

export interface Run {
  planId: string
  startedAt: number
  itemIndex: number
  itemStartedAt: number[]
  finishedAt?: number
}

export const MINUTE = 60_000
const ON_TIME_THRESHOLD = 30_000

export function startRun(plan: Plan, now: number): Run {
  return { planId: plan.id, startedAt: now, itemIndex: 0, itemStartedAt: [now] }
}

export function advanceRun(plan: Plan, run: Run, now: number): Run {
  if (run.finishedAt !== undefined) return run
  const itemIndex = run.itemIndex + 1
  if (itemIndex >= plan.items.length) return { ...run, itemIndex, finishedAt: now }
  return { ...run, itemIndex, itemStartedAt: [...run.itemStartedAt, now] }
}

export function targetEnd(plan: Plan, run: Run): number {
  if (!plan.endBy) {
    return run.startedAt + plan.items.reduce((total, item) => total + item.minutes * MINUTE, 0)
  }

  const [hours, minutes] = plan.endBy.split(':').map(Number)
  const end = new Date(run.startedAt)
  end.setHours(hours, minutes, 0, 0)
  return end.getTime()
}

export function calculatePace(plan: Plan, run: Run, now: number) {
  const end = targetEnd(plan, run)
  const timeToEnd = end - (run.finishedAt ?? now)
  const current = run.finishedAt === undefined ? plan.items[run.itemIndex] : undefined
  const later = current ? plan.items.slice(run.itemIndex + 1) : []
  const remaining = current ? current.minutes * MINUTE - (now - run.itemStartedAt[run.itemIndex]) : 0
  const remainingBudget = Math.max(0, remaining)
  const available = timeToEnd - remainingBudget
  const laterBudget = later.reduce((total, item) => total + item.minutes * MINUTE, 0)
  const difference = available - laterBudget
  const estimatedEnd = (run.finishedAt ?? now) + remainingBudget + laterBudget
  const redistributed = difference < 0 && laterBudget > 0
    ? later.map(item => Math.max(1, Math.round(item.minutes * available / laterBudget)))
    : null

  return { end, estimatedEnd, current, later, remaining, difference, redistributed }
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatCountdown(ms: number): string {
  const seconds = Math.ceil(Math.abs(ms) / 1000)
  const minutes = Math.floor(seconds / 60)
  const rest = twoDigits(seconds % 60)
  return ms < 0 ? `+${minutes}:${rest} over` : `${twoDigits(minutes)}:${rest}`
}

export function isBehind(ms: number): boolean {
  return ms <= -ON_TIME_THRESHOLD
}

export function formatDifference(ms: number): string {
  if (Math.abs(ms) < ON_TIME_THRESHOLD) return 'On time'
  const minutes = Math.round(Math.abs(ms) / MINUTE)
  return `${minutes} min ${isBehind(ms) ? 'behind' : 'ahead'}`
}

export function formatTime(ms: number): string {
  const time = new Date(ms)
  return `${twoDigits(time.getHours())}:${twoDigits(time.getMinutes())}`
}

export function formatEnd(ms: number): string {
  return `ends ${formatTime(ms)}`
}

export function formatDone(finishedAt: number, difference: number): string {
  return `Done ${formatTime(finishedAt)} · ${formatDifference(difference)}`
}
