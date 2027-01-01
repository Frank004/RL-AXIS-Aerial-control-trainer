import { test, expect } from '../helpers/fixtures.ts';
import { act, expectSettled, openApp, openSettings, padBindingLabel, sampleText, selectSettingsTab, setTimer, startMatch, startPractice, startRings } from '../helpers/app.ts';
import { BTN, DUALSENSE_ID, frames } from '../helpers/gamepad.ts';
import { en } from '../helpers/i18n.ts';

test.describe('gamepad: connection and menus', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('connecting and disconnecting updates the device line', async ({ page, pad }) => {
    const device = page.locator('#menu-device');
    await expect(device).toHaveText(en('dev.none'));
    await expect(page.locator('html')).toHaveClass(/\bnopad\b/);
    await pad.connect();
    await expect(device).toHaveText(en('dev.xbox'));
    await expect(page.locator('html')).not.toHaveClass(/\bnopad\b/);
    await pad.disconnect();
    await expect(device).toHaveText(en('dev.none'));
    await expect(page.locator('#overlay')).toBeHidden(); // a disconnect on the menu does not pause anything
    await pad.connect({ id: DUALSENSE_ID });
    await expect(device).toHaveText(en('dev.ps5'));
  });

  test('D-pad and stick move the focus, A confirms, B goes back', async ({ page, pad }) => {
    await pad.connect();
    await expect(act(page, 'menu', 'start')).toBeFocused();
    await pad.tap(BTN.DOWN);
    await expect(act(page, 'menu', 'endless')).toBeFocused();
    await pad.tap(BTN.UP);
    await expect(act(page, 'menu', 'start')).toBeFocused();
    await pad.setAxis(1, 1); // stick down
    await expect(act(page, 'menu', 'endless')).toBeFocused();
    await pad.setAxis(1, 0);
    await pad.tap(BTN.Y); // next option
    await expect(act(page, 'menu', 'touch')).toBeFocused();

    await act(page, 'menu', 'settings').focus();
    await pad.tap(BTN.A);
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await pad.tap(BTN.RIGHT); // left and right walk the tab row
    await expect(act(page, 'overlay', 'set-tab', 'camera')).toBeFocused();
    await pad.tap(BTN.RIGHT);
    await expect(act(page, 'overlay', 'set-tab', 'controls')).toBeFocused();
    await pad.tap(BTN.A);
    await expect(act(page, 'overlay', 'set-tab', 'controls')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#set-device')).toContainText(en('dev.xbox'));
    await pad.tap(BTN.B);
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
  });

  test('a held D-pad direction repeats, and stops when released', async ({ page, pad }) => {
    await pad.connect();
    // Every focus move is logged in the page: the focus only rests ~130 ms on each item while repeating.
    await page.evaluate(() => {
      const log: string[] = [];
      (window as unknown as { __focusLog: string[] }).__focusLog = log;
      document.addEventListener('focusin', (e) => { log.push((e.target as HTMLElement).dataset.act ?? '?'); });
    });
    const log = () => page.evaluate(() => [...(window as unknown as { __focusLog: string[] }).__focusLog]);
    await pad.hold(BTN.DOWN);
    // One step at once, then auto-repeat, with no other press.
    await expect.poll(async () => (await log()).length).toBeGreaterThanOrEqual(5);
    expect((await log()).slice(0, 5)).toEqual(['endless', 'touch', 'rings', 'practice', 'cars']);
    await pad.release(BTN.DOWN);
    const moves = (await log()).length;
    await frames(page, 40);
    expect((await log()).length).toBe(moves);
  });

  test('a confirm button held through a screen change does not confirm again', async ({ page, pad }) => {
    await pad.connect();
    await act(page, 'menu', 'rings').focus();
    await pad.hold(BTN.A);
    await expect(page.locator('#overlay h2')).toHaveText(en('rings.title'));
    await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
    // Still held: the launch button under the focus must not fire.
    await frames(page, 40);
    await expect(page.locator('#overlay h2')).toHaveText(en('rings.title'));
    await expect(page.locator('#hud .rings-hud-top')).toBeHidden();
    // A new press does.
    await pad.release(BTN.A);
    await pad.tap(BTN.A);
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#hud .rings-hud-top')).toBeVisible();
  });

  test('the Menu button pauses and resumes; held play buttons show in practice', async ({ page, pad }) => {
    await pad.connect();
    await startPractice(page);
    const chipsOn = page.locator('#g-chips .chip.on');
    await pad.hold(BTN.X);
    await expect(chipsOn).toHaveCount(1);
    await expect(chipsOn).toContainText(en('act.rollLeft'));
    await pad.hold(BTN.RB);
    await expect(page.locator('#p-boost')).toHaveClass(/\bon\b/);
    await frames(page, 30); // held means held: nothing drops while the buttons stay down
    await expect(chipsOn).toHaveCount(1);
    await expect(page.locator('#p-boost')).toHaveClass(/\bon\b/);
    await pad.neutral();
    await expect(chipsOn).toHaveCount(0);
    await expect(page.locator('#p-boost')).not.toHaveClass(/\bon\b/);

    await pad.tap(BTN.MENU);
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await pad.tap(BTN.MENU);
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#practice .panel')).toBeVisible();
  });
});

test.describe('gamepad: binding assignment in Settings › Controls', () => {
  const status = '#cap-status';

  test.beforeEach(async ({ page, pad }) => {
    await openApp(page);
    await pad.connect();
    await openSettings(page, 'controls');
    await expect(padBindingLabel(page, 'boost')).toHaveText('RB');
  });

  test('assigns a button, uses it in play and keeps it after a reload', async ({ page, pad }) => {
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await expect(page.locator(status)).toHaveClass(/\bwarn\b/);
    await pad.hold(BTN.LS);
    await expect(page.locator(status)).toHaveText(en('set.capture.release'));
    await expect(padBindingLabel(page, 'boost')).toHaveText('RB'); // not saved until the button is let go
    await pad.release(BTN.LS);
    await expect(padBindingLabel(page, 'boost')).toHaveText('LS');
    await expect(page.locator(status)).toHaveText(en('set.keys'));
    await expect(page.locator(status)).not.toHaveClass(/\bwarn\b/);
    await expect(page.locator('#overlay .bindrow .msg.warn')).toHaveCount(0);

    await act(page, 'overlay', 'close').click();
    await startPractice(page);
    await pad.hold(BTN.RB);
    await frames(page, 10);
    await expect(page.locator('#p-boost')).not.toHaveClass(/\bon\b/);
    await pad.release(BTN.RB);
    await pad.hold(BTN.LS);
    await expect(page.locator('#p-boost')).toHaveClass(/\bon\b/);
    await pad.release(BTN.LS);

    await page.reload();
    await expect(page.locator('#menu')).toBeVisible();
    await pad.connect();
    await openSettings(page, 'controls');
    await expect(padBindingLabel(page, 'boost')).toHaveText('LS');
  });

  test('Reset in Rings: the assigned button asks first and resets on the second press; the old button does nothing', async ({ page, pad }) => {
    await expect(padBindingLabel(page, 'reset')).toHaveText('View');
    await act(page, 'overlay', 'bind-pad', 'reset').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.tap(BTN.RS);
    await expect(padBindingLabel(page, 'reset')).toHaveText('RS');
    await act(page, 'overlay', 'close').click();

    await startRings(page);
    const banner = page.locator('#r-banner'), deaths = page.locator('#r-deaths');
    await pad.tap(BTN.VIEW); // no longer Reset
    await frames(page, 5);
    await expect(banner).toHaveAttribute('data-kind', 'ready');
    await pad.tap(BTN.RS);
    await expect(banner).toHaveAttribute('data-kind', 'ask');
    await expect(banner).toContainText(en('rings.resetAsk.sub', 'RS'));
    await expect(deaths).toHaveText('0');
    await pad.tap(BTN.RS);
    await expect(banner).toHaveAttribute('data-kind', 'fail');
    await expect(deaths).toHaveText('1');
  });

  test('a capture started with a button down waits for it to be released first', async ({ page, pad }) => {
    await pad.hold(BTN.A);
    await act(page, 'overlay', 'bind-pad', 'jump').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.neutral'));
    await frames(page, 10);
    await expect(page.locator(status)).toHaveText(en('set.capture.neutral'));
    await pad.release(BTN.A);
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.tap(BTN.RS);
    await expect(padBindingLabel(page, 'jump')).toHaveText('RS');
  });

  test('assigns an axis direction; the stick axes are never taken', async ({ page, pad }) => {
    await act(page, 'overlay', 'bind-pad', 'gas').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.setAxis(0, 1); // the flight stick
    await frames(page, 10);
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.setAxis(0, 0);
    await pad.setAxis(3, -1);
    await expect(page.locator(status)).toHaveText(en('set.capture.release'));
    await pad.setAxis(3, 0);
    await expect(padBindingLabel(page, 'gas')).toHaveText('Axis 3−');
  });

  test('a duplicate binding is flagged on both rows; clear and reset undo it', async ({ page, pad }) => {
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.tap(BTN.X); // already roll left
    await expect(padBindingLabel(page, 'boost')).toHaveText('X');
    const warnings = page.locator('#overlay .bindrow .msg.warn');
    await expect(warnings).toHaveCount(2);
    await expect(warnings.first()).toHaveText(en('set.dup', en('act.boost')));
    await expect(warnings.last()).toHaveText(en('set.dup', en('act.rollLeft')));

    await act(page, 'overlay', 'clear-pad', 'boost').click();
    await expect(padBindingLabel(page, 'boost')).toHaveText('—');
    await expect(warnings).toHaveCount(0);
    await act(page, 'overlay', 'reset-profile').click();
    await expect(padBindingLabel(page, 'boost')).toHaveText('RB');
  });

  test('Escape cancels a capture that is waiting for a press', async ({ page }) => {
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await page.keyboard.press('Escape');
    await expect(page.locator(status)).toHaveText(en('set.keys'));
    await expect(page.locator(status)).not.toHaveClass(/\bwarn\b/);
    await expect(padBindingLabel(page, 'boost')).toHaveText('RB');
    // Escape cancelled the capture only: Settings stays open and takes clicks again.
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await selectSettingsTab(page, 'interface');
    await selectSettingsTab(page, 'controls');
    // ...and the next Escape is an ordinary "back".
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay')).toBeHidden();
  });

  test('Escape cancels a capture while the pressed button is still down, and that button does nothing', async ({ page, pad }) => {
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.hold(BTN.B); // B is "back" in menus
    await expect(page.locator(status)).toHaveText(en('set.capture.release'));
    await page.keyboard.press('Escape');
    await expect(page.locator(status)).toHaveText(en('set.keys'));
    await expect(padBindingLabel(page, 'boost')).toHaveText('RB');
    await frames(page, 30); // B is still held: it must not close Settings
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await pad.release(BTN.B);
    await frames(page, 10);
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await pad.tap(BTN.B); // a new press is a normal "back"
    await expect(page.locator('#overlay')).toBeHidden();
  });

  test('while capturing, a click only gives the capture up, and the Menu button is captured instead of closing', async ({ page, pad }) => {
    await act(page, 'overlay', 'bind-pad', 'hint').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    // A click is the way out for someone with no keyboard: it ends the capture and does nothing else, whatever it landed on.
    await act(page, 'overlay', 'set-tab', 'interface').click();
    await frames(page, 5);
    await expect(act(page, 'overlay', 'set-tab', 'controls')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator(status)).toHaveText(en('set.keys'));
    await act(page, 'overlay', 'bind-pad', 'hint').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.tap(BTN.MENU);
    await expect(padBindingLabel(page, 'hint')).toHaveText('Menu');
    await expect(padBindingLabel(page, 'boost')).toHaveText('RB');
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
  });

  test('a disconnect during a capture says the controller is gone and leaves it pending; it completes after reconnecting', async ({ page, pad }) => {
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.disconnect();
    await frames(page, 10);
    // Fixed in AXIS-06: the prompt used to stay as it was, with nothing telling the player the controller was gone.
    await expect(page.locator(status)).toHaveText(`${en('dev.none')} (${en('set.capture.cancel')})`);
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await pad.connect();
    await expect(page.locator(status)).toHaveText(en('set.capture.press')); // back: the prompt asks for the press again
    await pad.tap(BTN.LS);
    await expect(padBindingLabel(page, 'boost')).toHaveText('LS');
    await expect(page.locator(status)).toHaveText(en('set.keys'));
  });

  test('a disconnect during a capture can still be cancelled with Escape', async ({ page, pad }) => {
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.press'));
    await pad.disconnect();
    await page.keyboard.press('Escape');
    await expect(page.locator(status)).toHaveText(en('set.keys'));
    await expect(padBindingLabel(page, 'boost')).toHaveText('Button 5'); // no device: generic names
    await selectSettingsTab(page, 'gameplay');
  });

  test('with no controller the capture says so and Escape cancels it', async ({ page, pad }) => {
    await pad.disconnect();
    await expect(page.locator('#set-device')).toContainText(en('dev.none'));
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator(status)).toHaveText(`${en('dev.none')} (${en('set.capture.cancel')})`);
    await page.keyboard.press('Escape');
    await expect(page.locator(status)).toHaveText(en('set.keys'));
    await selectSettingsTab(page, 'gameplay');
  });

  test('keyboard binding: assign a key, and cancel with Escape', async ({ page }) => {
    const label = page.locator('#overlay .slot', { has: page.locator('[data-act="bind-key"][data-v="boost"]') }).locator('.kbd');
    await expect(label).toHaveText('F');
    await act(page, 'overlay', 'bind-key', 'boost').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.key'));
    await page.keyboard.press('KeyG');
    await expect(label).toHaveText('G');
    await act(page, 'overlay', 'bind-key', 'boost').click();
    await expect(page.locator(status)).toHaveText(en('set.capture.key'));
    await page.keyboard.press('Escape');
    await expect(page.locator(status)).toHaveText(en('set.keys'));
    await expect(label).toHaveText('G');
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
  });
});

test.describe('gamepad: disconnect during play', () => {
  test('in practice: pauses with the reason, and a button held across it stays released until pressed again', async ({ page, pad }) => {
    await openApp(page);
    await pad.connect();
    await startPractice(page);
    const chipsOn = page.locator('#g-chips .chip.on');
    await pad.hold(BTN.X);
    await pad.hold(BTN.RB);
    await expect(chipsOn).toHaveCount(1);
    await expect(page.locator('#p-boost')).toHaveClass(/\bon\b/);

    await pad.disconnect();
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.disc'));
    const frozen = await sampleText(page, '#p-err');
    expect(frozen[1]).toBe(frozen[0]);

    // Plugged back in with the same buttons still down.
    await pad.connect();
    await pad.hold(BTN.X);
    await pad.hold(BTN.RB);
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title')); // reconnecting does not resume by itself
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await frames(page, 30);
    await expect(chipsOn).toHaveCount(0);
    await expect(page.locator('#p-boost')).not.toHaveClass(/\bon\b/);
    await expectSettled(page, '#p-err'); // the roll it had dies out: the held button is not turning the car

    await pad.neutral();
    await pad.hold(BTN.X);
    await expect(chipsOn).toHaveCount(1);
  });

  test('in a match: pauses, the clock stops, and play waits for the held button to be let go', async ({ page, pad }) => {
    await openApp(page);
    await setTimer(page, 6);
    await pad.connect();
    await startMatch(page);
    await expect(page.locator('#h-banner')).not.toContainText(en('hud.ready'));
    const chipsOn = page.locator('#g-chips .chip.on');
    await pad.hold(BTN.X);
    await expect(chipsOn).toHaveCount(1);

    await pad.disconnect();
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.disc'));
    const frozen = await sampleText(page, '#h-clock');
    expect(frozen[1]).toBe(frozen[0]);

    await pad.connect();
    await pad.hold(BTN.X);
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#h-banner')).toHaveText(en('pause.neutral'));
    await frames(page, 20);
    await expect(chipsOn).toHaveCount(0);
    await expect(page.locator('#h-banner')).toHaveText(en('pause.neutral'));
    await pad.release(BTN.X);
    await expect(page.locator('#h-banner')).not.toContainText(en('pause.neutral'));
    await pad.hold(BTN.X);
    await expect(chipsOn).toHaveCount(1);
  });

  test('a second controller unplugging does not pause the game', async ({ page, pad }) => {
    await openApp(page);
    await pad.connect();
    await startPractice(page);
    await page.evaluate(() => {
      const other = { id: 'Other pad', index: 2, connected: false, mapping: '', buttons: [], axes: [] };
      window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: other }));
    });
    await frames(page, 10);
    await expect(page.locator('#overlay')).toBeHidden();
  });
});
