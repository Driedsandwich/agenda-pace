import type { Item, Plan } from './pace.ts'

export const MAX_PLANS = 20
export const MAX_NAME_LENGTH = 64

export const starterPlans: Plan[] = [
  {
    id: 'meeting', title: 'Meeting 30 min',
    items: [
      { name: 'Check-in', minutes: 3 },
      { name: 'Updates', minutes: 10 },
      { name: 'Discussion', minutes: 12 },
      { name: 'Decisions & actions', minutes: 5 },
    ],
  },
  {
    id: 'talk', title: 'Talk 15 min',
    items: [
      { name: 'Opening', minutes: 2 },
      { name: 'Problem', minutes: 3 },
      { name: 'Solution', minutes: 5 },
      { name: 'Demo', minutes: 4 },
      { name: 'Close', minutes: 1 },
    ],
  },
  {
    id: 'morning', title: 'Morning', endBy: '08:15',
    items: [
      { name: 'Wake & wash', minutes: 10 },
      { name: 'Dress', minutes: 10 },
      { name: 'Breakfast', minutes: 15 },
      { name: 'Pack bag', minutes: 5 },
    ],
  },
]

export function isEndBy(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function isDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function isItem(value: unknown): value is Item {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<Item>
  return typeof item.name === 'string' && !!item.name.trim() && isDuration(item.minutes)
}

function isPlan(value: unknown): value is Plan {
  if (!value || typeof value !== 'object') return false
  const plan = value as Partial<Plan>
  return typeof plan.id === 'string' && !!plan.id && typeof plan.title === 'string' && !!plan.title.trim()
    && (plan.endBy === undefined || (typeof plan.endBy === 'string' && isEndBy(plan.endBy)))
    && Array.isArray(plan.items) && plan.items.length > 0 && plan.items.every(isItem)
}

export function isPlanList(value: unknown): value is Plan[] {
  return Array.isArray(value) && value.length <= MAX_PLANS && value.every(isPlan)
    && new Set(value.map(plan => plan.id)).size === value.length
}
