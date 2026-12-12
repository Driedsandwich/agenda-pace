import {
  ListContainerProperty,
  ListItemContainerProperty,
  RebuildPageContainer,
  TextContainerProperty,
} from '@evenrealities/even_hub_sdk'
import { getTextWidth } from '@evenrealities/pretext'
import {
  calculatePace, formatCountdown, formatDifference, formatDone, formatEnd, formatTime, isBehind,
  type Item, type Plan, type Run,
} from './pace.ts'
import { MAX_NAME_LENGTH } from './plans.ts'

export type Layout = 'A' | 'B'

const ROWS = 6
const LINE_HEIGHT = 27
const PADDING = 8
const PAGE_WIDTH = 560
const TITLE_BORDER = 1
type View = { kind: 'current' | 'agenda' | 'remaining'; start: number }
type Pace = ReturnType<typeof calculatePace>

export function viewsFor(plan: Plan, run: Run, layout: Layout): View[] {
  if (run.finishedAt !== undefined) return [{ kind: 'current', start: 0 }]

  const lastStart = Math.max(0, plan.items.length - ROWS)
  const activeStart = Math.min(Math.floor(run.itemIndex / ROWS) * ROWS, lastStart)
  const views: View[] = layout === 'B'
    ? [{ kind: 'agenda', start: activeStart }]
    : [{ kind: 'current', start: 0 }]
  for (let start = run.itemIndex + 1; start < plan.items.length; start += ROWS) {
    views.push({ kind: 'remaining', start })
  }
  if (run.itemIndex === plan.items.length - 1) {
    views.push({ kind: 'remaining', start: plan.items.length })
  }
  if (layout === 'B') {
    for (let offset = 0; offset < plan.items.length; offset += ROWS) {
      const start = Math.min(offset, lastStart)
      if (start !== activeStart) views.push({ kind: 'agenda', start })
    }
  }
  return views
}

function label(value: string, cells: number): string {
  const clean = value.trim().replace(/\s+/g, ' ')
  const result: string[] = []
  let used = 0
  for (const char of clean) {
    used += /^[ -~]$/.test(char) ? 1 : 2
    if (used > cells) return result.slice(0, -1).join('') + '…'
    result.push(char)
  }
  return result.join('')
}

function fitLine(value: string, width: number, prefix = '', suffix = ''): string {
  const clean = value.trim().replace(/\s+/g, ' ')
  if (getTextWidth(prefix + clean + suffix) <= width) return prefix + clean + suffix

  let shortened = ''
  for (const char of clean) {
    if (getTextWidth(`${prefix}${shortened}${char}…${suffix}`) > width) break
    shortened += char
  }
  return `${prefix}${shortened.trimEnd()}…${suffix}`
}

function box(
  id: number, name: string, content: string, x: number, y: number, width: number, height: number,
  border = 0, capture = false,
): TextContainerProperty {
  return new TextContainerProperty({
    containerID: id, containerName: name, content, xPosition: x, yPosition: y, width, height,
    paddingLength: PADDING, borderWidth: border, borderColor: 12, isEventCapture: capture ? 1 : 0,
  })
}

function textPage(key: string, ...boxes: TextContainerProperty[]) {
  return { key, payload: new RebuildPageContainer({ containerTotalNum: boxes.length, textObject: boxes }) }
}

export function planListPage(plans: Plan[]) {
  const title = box(1, 'plansTitle', 'Agenda Pace', 8, 4, 560, 44, 0, plans.length === 0)
  if (plans.length === 0) {
    const empty = box(2, 'empty', 'No plans yet. Add one on your phone.', 8, 58, 560, 70)
    return textPage('plans', title, empty)
  }

  const list = new ListContainerProperty({
    containerID: 2, containerName: 'plansList', xPosition: 8, yPosition: 48, width: 560, height: 232,
    borderWidth: 1, borderColor: 12, isEventCapture: 1,
    itemContainer: new ListItemContainerProperty({
      itemCount: plans.length, itemWidth: 0, isItemSelectBorderEn: 1,
      itemName: plans.map(plan => label(plan.title, MAX_NAME_LENGTH)),
    }),
  })
  return {
    key: 'plans',
    payload: new RebuildPageContainer({ containerTotalNum: 2, textObject: [title], listObject: [list] }),
  }
}

function status(pace: Pace, run: Run, total: number): string {
  const end = isBehind(pace.difference) ? `est. ${formatTime(pace.estimatedEnd)}` : formatEnd(pace.end)
  // First-look test: wearers could not tell what a tap does while a plan runs, so the status line says it.
  const tap = run.itemIndex + 1 >= total ? 'tap: finish' : 'tap: next'
  return `${formatDifference(pace.difference)} · ${end} · ${run.itemIndex + 1}/${total} · ${tap}`
}

function rows(items: Item[], start: number, current: number, adjusted: number[] | null) {
  const nameWidth = 324
  const timeWidth = 196
  const height = ROWS * LINE_HEIGHT + 2 * PADDING
  const names = items.map((item, index) => fitLine(
    item.name, nameWidth - 2 * PADDING, start + index === current ? '▶ ' : '',
  ))
  const minutes = items.map((item, index) => {
    const suggested = adjusted?.[start + index - current - 1]
    const amount = suggested === undefined || suggested === item.minutes ? `${item.minutes}` : `${item.minutes}→${suggested}`
    return fitLine(amount, timeWidth - 2 * PADDING, '', ' min')
  })
  return [
    box(2, 'rowNames', names.join('\n'), 8, 55, nameWidth, height),
    box(3, 'rowMinutes', minutes.join('\n'), 8 + nameWidth, 55, timeWidth, height),
  ]
}

export function runPage(plan: Plan, run: Run, viewIndex: number, layout: Layout, now: number) {
  const pace = calculatePace(plan, run, now)
  if (run.finishedAt !== undefined) {
    return textPage('done',
      box(1, 'done', formatDone(run.finishedAt, pace.difference), 8, 84, 560, 100, 2, true),
      box(2, 'return', 'Tap for plans', 8, 208, 560, 54),
    )
  }

  const views = viewsFor(plan, run, layout)
  const view = views[viewIndex] ?? views[0]
  const key = `${view.kind}-${view.start}`
  const footer = status(pace, run, plan.items.length)
  const current = plan.items[run.itemIndex]
  const countdown = formatCountdown(pace.remaining)
  if (view.kind === 'remaining' || view.kind === 'agenda') {
    const isRemaining = view.kind === 'remaining'
    const items = plan.items.slice(view.start, view.start + ROWS)
    const adjusted = isBehind(pace.difference) ? pace.redistributed : null
    const timer = pace.remaining < 0 ? countdown : `${countdown} left`
    const title = isRemaining
      ? `Remaining · ${adjusted ? 'adjusted' : 'planned'}`
      : fitLine(current.name, PAGE_WIDTH - 2 * (PADDING + TITLE_BORDER), '▶ ', ` · ${timer}`)
    const above = !isRemaining && view.start > 0
    const below = !isRemaining && view.start + items.length < plan.items.length
    return textPage(key,
      box(1, 'rowsTitle', title, 8, 4, PAGE_WIDTH, 46, TITLE_BORDER, true),
      ...(items.length
        ? rows(items, view.start, run.itemIndex, adjusted)
        : [box(2, 'emptyRows', 'No later items', 8, 64, 560, 56)]),
      ...(above ? [box(5, 'moreAbove', '↑', 528, 55, 40, LINE_HEIGHT + 2 * PADDING)] : []),
      ...(below ? [box(6, 'moreBelow', '↓', 528, 55 + (ROWS - 1) * LINE_HEIGHT, 40, LINE_HEIGHT + 2 * PADDING)] : []),
      box(4, 'status', footer, 8, 238, PAGE_WIDTH, 46),
    )
  }

  return textPage(key,
    box(1, 'current', fitLine(current.name, PAGE_WIDTH - 2 * PADDING), 8, 4, PAGE_WIDTH, 72, 0, true),
    box(2, 'countdown', countdown, 8, 104, PAGE_WIDTH, 70, 3),
    box(3, 'status', footer, 8, 224, PAGE_WIDTH, 54),
  )
}
