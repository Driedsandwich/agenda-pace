import { OsEventTypeList, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk'

const {
  CLICK_EVENT, DOUBLE_CLICK_EVENT, FOREGROUND_ENTER_EVENT, ABNORMAL_EXIT_EVENT,
  SYSTEM_EXIT_EVENT, SCROLL_TOP_EVENT, SCROLL_BOTTOM_EVENT,
} = OsEventTypeList

type InputBridge = Pick<EvenAppBridge, 'onEvenHubEvent' | 'shutDownPageContainer'>
export type Action =
  | { kind: 'select'; index: number }
  | { kind: 'tap' | 'foreground' | 'exit' }
  | { kind: 'scroll'; step: 1 | -1 }

function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? CLICK_EVENT
}

export function listenForInput(
  bridge: InputBridge,
  onAction: (action: Action) => void,
  send: (task: () => Promise<unknown>) => void,
) {
  return bridge.onEvenHubEvent((event: EvenHubEvent) => {
    const sysType = eventTypeOf(event.sysEvent)
    const textType = eventTypeOf(event.textEvent)
    const listType = eventTypeOf(event.listEvent)

    if ([sysType, textType, listType].includes(DOUBLE_CLICK_EVENT)) {
      send(() => {
        console.log('exit-confirm')
        return bridge.shutDownPageContainer(1)
      })
      return
    }

    if (sysType === SYSTEM_EXIT_EVENT || sysType === ABNORMAL_EXIT_EVENT) {
      onAction({ kind: 'exit' })
    } else if (sysType === FOREGROUND_ENTER_EVENT) {
      onAction({ kind: 'foreground' })
    } else if (listType === CLICK_EVENT) {
      onAction({ kind: 'select', index: event.listEvent?.currentSelectItemIndex ?? 0 })
    } else if (sysType === CLICK_EVENT || textType === CLICK_EVENT) {
      onAction({ kind: 'tap' })
    } else {
      const scroll = textType ?? sysType
      if (scroll === SCROLL_TOP_EVENT) onAction({ kind: 'scroll', step: 1 })
      if (scroll === SCROLL_BOTTOM_EVENT) onAction({ kind: 'scroll', step: -1 })
    }
  })
}
