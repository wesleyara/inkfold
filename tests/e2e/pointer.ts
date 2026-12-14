import { expect, type Locator, type Page } from '@playwright/test'

/** Bits of `PointerEvent.buttons`. */
export const TIP = 1
export const RIGHT = 2
export const MIDDLE = 4

export type Button = 'none' | 'left' | 'right' | 'middle'

/**
 * Sends pen events with any button and pressure (`force`, 0 to 1), which `page.mouse` cannot do.
 */
export async function penOn(window: Page) {
  const session = await window.context().newCDPSession(window)
  return (
    type: 'mousePressed' | 'mouseMoved' | 'mouseReleased',
    x: number,
    y: number,
    button: Button,
    buttons: number,
    force?: number,
  ) =>
    session.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button,
      buttons,
      clickCount: type === 'mouseMoved' ? 0 : 1,
      pointerType: 'pen',
      ...(force === undefined ? {} : { force }),
    })
}

/** Drags `source` with the mouse and drops it just above `target` (before that page). */
export async function dragAbove(window: Page, source: Locator, target: Locator): Promise<void> {
  const from = (await source.boundingBox())!
  const to = (await target.boundingBox())!
  await window.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await window.mouse.down()
  await window.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 3 })
  await window.mouse.move(to.x + to.width / 2, to.y + 8, { steps: 8 })
  await expect(window.getByTestId('drop-indicator')).toHaveCount(1)
  await window.mouse.up()
}
