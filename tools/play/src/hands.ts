/**
 * How a session's captain presses things.
 *
 * Two kinds of captain fly the same first voyage: one with a keyboard and a
 * mouse, and one with nothing but thumbs on a phone. What they do is the
 * same. How each thing is pressed is not, and that difference is all that is
 * here, so the voyage itself is written once (`firstVoyage.ts`).
 *
 * The thumbs are real touches, sent through the browser's own input path one
 * finger at a time, so the page receives what a phone's screen would give
 * it: a touch that lands, moves and lifts, and a second one beside it. It is
 * still Chromium behaving as a phone, and not a phone.
 */

import type * as Playwright from 'playwright';

export interface PressOptions {
  readonly timeout?: number;
  /** Do not wait for a navigation the press is not going to cause. */
  readonly noWaitAfter?: boolean;
}

export interface Hands {
  /** What this kind of captain is called in a report. */
  readonly name: string;
  /** The word for the control that asks a berth to take her in, as the glass shows it. */
  readonly berthControl: string;
  /** Press a control on the page. */
  press(control: Playwright.Locator, options?: PressOptions): Promise<void>;
  /** Light the engine and keep it lit. The returned function lets it go. */
  burn(page: Playwright.Page): Promise<() => Promise<void>>;
  /**
   * Ask the nearest berth to take her in, and say whether anything was pressed.
   *
   * A key is always there to press. A button on the glass is not: it goes
   * with the sky, so once the hull is alongside there is nothing to press,
   * and that is not a fault. `takeHerIn` does not ask for a press unless the
   * sky is up, because a key pressed at a berth used to be counted as a
   * second request to land; this is the same guard from the other side.
   */
  berth(page: Playwright.Page): Promise<boolean>;
  /** Open the chart from the sky. */
  chart(page: Playwright.Page): Promise<void>;
  /** Spool for the plotted course. */
  spool(page: Playwright.Page): Promise<void>;
}

/** A keyboard and a mouse, on the keys the game is bound to as it ships. */
export const KEYS: Hands = {
  name: 'a keyboard and a mouse',
  berthControl: 'L',
  press: (control, options = {}) => control.click(options),
  async burn(page) {
    await page.focus('body');
    await page.keyboard.down('ArrowUp');
    return () => page.keyboard.up('ArrowUp');
  },
  async berth(page) {
    await page.keyboard.press('KeyL');
    return true;
  },
  async chart(page) {
    await page.focus('body');
    await page.keyboard.press('KeyM');
  },
  async spool(page) {
    await page.keyboard.press('KeyJ');
  },
};

/** One finger on the glass. */
interface Finger {
  readonly id: number;
  x: number;
  y: number;
}

/**
 * How long a finger that has dragged something rests before it lifts.
 *
 * A finger lifted while it is still moving is a flick. The browser lets what
 * it was scrolling coast on, and takes the next tap anywhere on the page to
 * mean "stop": it stops the coast and presses nothing. That is how a phone
 * behaves and no fault of a page, but a session that flicks and then presses
 * a button has pressed nothing, and says the button is broken.
 *
 * Tried against a page that counted clicks. Lifted 41 ms or less after its
 * last move, the column coasted and the tap after it was swallowed; at 61 ms
 * and more the column stayed where it was left and the tap pressed. This is
 * four times that, and it is a floor: a slow machine only rests longer.
 */
const REST_BEFORE_LIFTING_MS = 250;

/**
 * Fingers on a page's screen.
 *
 * A finger going down or moving is sent with every finger that is down
 * named, which is how the browser is told about touches: the one that
 * changed is the one it reports. So this keeps the set, and a finger held
 * here stays held while another is put down beside it.
 *
 * A finger coming up is sent the other way round: the event names the finger
 * that is leaving and no other. That is not what the protocol's description
 * says, and it was found by trying each way against a page that printed what
 * it received. Named with the fingers that stay, an end lifted those and
 * kept the one that was meant to go; left out of a move, a finger was not
 * lifted at all.
 */
export class Touches {
  private readonly down = new Map<number, Finger>();

  private constructor(private readonly cdp: Playwright.CDPSession) {}

  /** Touches for a page. Chromium only, like the rest of these tools. */
  static async on(page: Playwright.Page): Promise<Touches> {
    const cdp = await page
      .context()
      .newCDPSession(page)
      .catch((error: unknown) => {
        throw new Error("touches need the browser's own protocol, and this one would not open it", {
          cause: error,
        });
      });
    return new Touches(cdp);
  }

  private send(
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    fingers: readonly Finger[] = [...this.down.values()],
  ): Promise<unknown> {
    return this.cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: fingers.map((finger) => ({ id: finger.id, x: finger.x, y: finger.y })),
    });
  }

  /** Put a finger down. */
  async put(id: number, x: number, y: number): Promise<void> {
    if (this.down.has(id)) throw new Error(`finger ${id} is already down`);
    this.down.set(id, { id, x, y });
    await this.send('touchStart');
  }

  /** Slide a finger that is down to somewhere else, in steps a page can follow. */
  async slide(id: number, x: number, y: number, steps = 6): Promise<void> {
    const finger = this.down.get(id);
    if (!finger) throw new Error(`finger ${id} is not down`);
    const from = { x: finger.x, y: finger.y };
    for (let step = 1; step <= steps; step++) {
      finger.x = from.x + ((x - from.x) * step) / steps;
      finger.y = from.y + ((y - from.y) * step) / steps;
      await this.send('touchMove');
    }
  }

  /** Lift a finger, and leave the others where they are. Lifting one that is not down is nothing. */
  async lift(id: number): Promise<void> {
    const finger = this.down.get(id);
    if (!finger) return;
    this.down.delete(id);
    await this.send('touchEnd', [finger]);
  }

  /**
   * Lift a finger that has dragged something, and leave the thing where it is.
   *
   * The finger rests first, so the browser reads a drag that stopped and not
   * a flick. Use it for anything scrolled by hand that is followed by a press.
   */
  async liftAtRest(id: number): Promise<void> {
    if (!this.down.has(id)) return;
    await new Promise((rested) => setTimeout(rested, REST_BEFORE_LIFTING_MS));
    await this.lift(id);
  }

  /** Lift every finger. */
  async liftAll(): Promise<void> {
    const fingers = [...this.down.values()];
    if (fingers.length === 0) return;
    this.down.clear();
    await this.send('touchEnd', fingers);
  }
}

/** Where on the page a control is, at its middle. Fails by name when it is not there. */
export async function middleOf(
  control: Playwright.Locator,
  what: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await control.first().boundingBox();
  if (!box) throw new Error(`${what} is not on the glass, so there is nowhere to press`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height };
}

/** The finger the stick is steered with, and the one the right-hand buttons are held with. */
export const LEFT_THUMB = 1;
export const RIGHT_THUMB = 2;

/**
 * Push the on-screen stick out to its rim, toward `angle` on the glass.
 *
 * The thumb comes down in the stick's part of the glass and slides further
 * than the stick can travel, so this needs no figure for that travel: past
 * the rim the stick's centre follows the thumb and the stick stays hard over.
 */
export async function pushStick(
  page: Playwright.Page,
  touches: Touches,
  angle: number,
): Promise<void> {
  const zone = await page.locator('.touch__zone').first().boundingBox();
  if (!zone) throw new Error('the stick is not on the glass: the on-screen helm was never drawn');
  // Far enough to be past the rim of any stick that fits in this zone.
  const reach = Math.min(zone.width, zone.height) * 0.45;
  const x = zone.x + zone.width / 2;
  const y = zone.y + zone.height / 2;
  await touches.put(LEFT_THUMB, x, y);
  await touches.slide(LEFT_THUMB, x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
}

/** A button of the on-screen helm, by what it asks for. */
export function helmButton(page: Playwright.Page, action: string): Playwright.Locator {
  return page.locator(`.touch__button[data-action="${action}"]`);
}

/**
 * Nothing but thumbs, on the helm the client draws on the glass.
 *
 * Every press is a tap, the engine is the stick pushed to its rim, and the
 * berth, the chart and the lane are the buttons along the bottom edge.
 */
export function thumbs(touches: Touches): Hands {
  return {
    name: 'thumbs on a phone',
    berthControl: 'Berth',
    press: (control, options = {}) => control.tap(options),
    async burn(page) {
      // North on the glass. Any heading would do: she comes round to it and
      // then burns, which is what the ticket tells a new captain to try.
      await pushStick(page, touches, -Math.PI / 2);
      return () => touches.lift(LEFT_THUMB);
    },
    async berth(page) {
      const button = helmButton(page, 'land');
      if ((await button.count()) === 0) return false;
      // Briefly: a button that was there a moment ago and has gone with the
      // sky is not waited for.
      return button.tap({ timeout: 3_000 }).then(
        () => true,
        () => false,
      );
    },
    chart: (page) => helmButton(page, 'chart').tap(),
    spool: (page) => helmButton(page, 'jump').tap(),
  };
}
