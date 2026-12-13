import { test, expect } from '../helpers/fixtures.ts';
import { act, blurWindow, expectSettled, openApp, sampleText, setTabHidden, setTimer, startMatch, startPractice, startRings } from '../helpers/app.ts';
import { BTN, frames } from '../helpers/gamepad.ts';
import { en } from '../helpers/i18n.ts';

/**
 * Focus loss and a hidden tab are synthetic here (the events are dispatched in the page): a
 * headless page cannot be defocused or hidden by the OS. Real window switching stays a manual check.
 */
test.describe('focus loss and hidden tab', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('blur in practice pauses with the reason and drops the held key', async ({ page }) => {
    await startPractice(page);
    const chipsOn = page.locator('#g-chips .chip.on');
    await page.keyboard.down('KeyQ');
    await page.keyboard.down('KeyF');
    await expect(chipsOn).toHaveCount(1);
    await expect(page.locator('#p-boost')).toHaveClass(/\bon\b/);

    await blurWindow(page);
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.lost'));
    const frozen = await sampleText(page, '#p-err');
    expect(frozen[1]).toBe(frozen[0]);

    // The keys are physically still down, but the app must not act on them after resuming.
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await frames(page, 30);
    await expect(chipsOn).toHaveCount(0);
    await expect(page.locator('#p-boost')).not.toHaveClass(/\bon\b/);
    await expectSettled(page, '#p-err'); // the spin it had dies out: nothing is turning the car any more

    // Letting go and pressing again works as usual.
    await page.keyboard.up('KeyQ');
    await page.keyboard.up('KeyF');
    await page.keyboard.down('KeyQ');
    await expect(chipsOn).toHaveCount(1);
    await page.keyboard.up('KeyQ');
  });

  test('blur with controller buttons held: nothing resumes until they are released and pressed again', async ({ page, pad }) => {
    await pad.connect();
    await startPractice(page);
    const chipsOn = page.locator('#g-chips .chip.on');
    await pad.hold(BTN.X);
    await pad.hold(BTN.RB);
    await pad.setAxis(0, 1);
    await expect(chipsOn).toHaveCount(1);
    await expect(page.locator('#p-boost')).toHaveClass(/\bon\b/);

    await blurWindow(page);
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.lost'));
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await frames(page, 30);
    await expect(chipsOn).toHaveCount(0);
    await expect(page.locator('#p-boost')).not.toHaveClass(/\bon\b/);
    await expectSettled(page, '#p-err'); // the stick is still pushed over, and the car comes to rest anyway

    await pad.neutral();
    await pad.hold(BTN.RB);
    await expect(page.locator('#p-boost')).toHaveClass(/\bon\b/);
  });

  test('a hidden tab pauses a match and stops its clock; showing the tab again does not resume it', async ({ page, pad }) => {
    await setTimer(page, 6);
    await pad.connect();
    await startMatch(page);
    await expect(page.locator('#h-banner')).not.toContainText(en('hud.ready'));
    const chipsOn = page.locator('#g-chips .chip.on');
    await pad.hold(BTN.X);
    await expect(chipsOn).toHaveCount(1);

    await setTabHidden(page, true);
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.lost'));
    const hidden = await sampleText(page, '#h-clock');
    expect(hidden[1]).toBe(hidden[0]);

    await setTabHidden(page, false);
    const shown = await sampleText(page, '#h-clock');
    expect(shown[1]).toBe(hidden[0]);
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));

    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#h-banner')).toHaveText(en('pause.neutral'));
    await frames(page, 20);
    await expect(chipsOn).toHaveCount(0);
    await pad.release(BTN.X);
    await expect(page.locator('#h-banner')).not.toContainText(en('pause.neutral'));
  });

  test('after Continue, the round clock waits with the "let go" banner and starts again on release', async ({ page, pad }) => {
    await setTimer(page, 6);
    await pad.connect();
    await startMatch(page);
    await expect(page.locator('#h-banner')).not.toContainText(en('hud.ready'));
    await pad.hold(BTN.X);
    await expect(page.locator('#g-chips .chip.on')).toHaveCount(1);
    await blurWindow(page);
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.lost'));
    const paused = await page.locator('#h-clock').innerText();

    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#h-banner')).toHaveText(en('pause.neutral'));
    const waiting = await sampleText(page, '#h-clock', 30);
    expect(waiting).toEqual([paused, paused]); // nothing was lost while the inputs were ignored
    await expect(page.locator('#result .card')).toBeHidden();

    await pad.release(BTN.X);
    await expect(page.locator('#h-banner')).not.toContainText(en('pause.neutral'));
    await expect(page.locator('#h-clock')).not.toHaveText(paused); // counting again
    await pad.hold(BTN.X);
    await expect(page.locator('#g-chips .chip.on')).toHaveCount(1);
    await pad.release(BTN.X);
  });

  test('a hidden tab in practice drops the held key', async ({ page }) => {
    await startPractice(page);
    const chipsOn = page.locator('#g-chips .chip.on');
    await page.keyboard.down('KeyE');
    await expect(chipsOn).toHaveCount(1);
    await setTabHidden(page, true);
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.lost'));
    await setTabHidden(page, false);
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await frames(page, 30);
    await expect(chipsOn).toHaveCount(0);
    await page.keyboard.up('KeyE');
  });

  test('blur in Rings pauses the run and drops the held keys', async ({ page }) => {
    await startRings(page);
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyF'); // gas and boost: launches the run
    await expect(page.locator('#r-boost')).toHaveAttribute('style', /width:\s*100%/);
    await expect(page.locator('#r-time')).not.toHaveClass(/\bheld\b/, { timeout: 20_000 }); // the run clock is counting
    await expect(page.locator('#r-time')).not.toHaveText('00:00.0'); // ...and has left zero
    await blurWindow(page);
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.lost'));
    const frozen = await sampleText(page, '#r-time');
    expect(frozen[0]).not.toBe('00:00.0');
    expect(frozen[1]).toBe(frozen[0]);
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#r-boost')).toHaveAttribute('style', /width:\s*0%/);
    await frames(page, 20);
    await expect(page.locator('#r-boost')).toHaveAttribute('style', /width:\s*0%/);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyF');
  });

  // Fixed in AXIS-06. Rings used to read gas, brake, jump and boost straight from the controller
  // (`pollRingsControls`), outside the "wait for neutral" gate that protects the other modes, so a
  // button held through the pause acted again as soon as it closed.
  test('blur in Rings with the controller boost held: boost stays off until pressed again', async ({ page, pad }) => {
    await pad.connect();
    await startRings(page);
    await pad.hold(BTN.RB);
    await expect(page.locator('#r-boost')).toHaveAttribute('style', /width:\s*100%/);
    await blurWindow(page);
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.lost'));
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    // Shortly after resuming (a boost burns for at least 0.1 s once started), read boost and the
    // car's state together: the car must still be alive on its run, so a boost that is off can
    // only mean the held button was ignored.
    await expect(async () => {
      const now = await page.evaluate(() => ({
        boost: document.getElementById('r-boost')!.style.width,
        deaths: document.getElementById('r-deaths')!.textContent,
        banner: document.getElementById('r-banner')!.dataset.kind ?? '',
      }));
      expect(now.deaths).toBe('0');
      expect(now.banner).not.toBe('fail');
      expect(now.boost).toBe('0%');
    }).toPass({ timeout: 3000 });
    await frames(page, 10);
    await expect(page.locator('#r-boost')).toHaveAttribute('style', /width:\s*0%/); // and it stays off
    // Letting go and pressing again is a new press.
    await pad.release(BTN.RB);
    await pad.hold(BTN.RB);
    await expect(page.locator('#r-boost')).toHaveAttribute('style', /width:\s*100%/);
  });

  // Gas, brake and jump are not part of the stick-and-rolls input the other modes wait on, so each
  // is checked on its own. The car sits on its platform ("ready") until any driving control is
  // used: while the button held across the pause is ignored, it must stay there.
  for (const [name, button] of [['gas', BTN.RT], ['brake', BTN.LT], ['boost', BTN.RB]] as const) {
    test(`Rings: ${name} held when the pause closes does not launch the car until it is pressed again`, async ({ page, pad }) => {
      await pad.connect();
      await startRings(page);
      const banner = page.locator('#r-banner');
      await expect(banner).toHaveAttribute('data-kind', 'ready');
      await blurWindow(page);
      await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.lost'));
      await pad.hold(button);
      await act(page, 'overlay', 'close').click();
      await expect(page.locator('#overlay')).toBeHidden();
      await frames(page, 20);
      await expect(banner).toHaveAttribute('data-kind', 'ready');
      await expect(page.locator('#r-time')).toHaveText('00:00.0');

      await pad.release(button);
      await frames(page, 5);
      await expect(banner).toHaveAttribute('data-kind', 'ready'); // letting go is not a press
      await pad.hold(button);
      await expect(banner).toBeHidden(); // launched
      await pad.release(button);
    });
  }

  test('Rings: the button that confirms Continue is also jump; held, it does not jump', async ({ page, pad }) => {
    await pad.connect();
    await startRings(page);
    const banner = page.locator('#r-banner');
    await expect(banner).toHaveAttribute('data-kind', 'ready');
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await expect(act(page, 'overlay', 'close')).toBeFocused();
    await frames(page, 3); // a button already down when a menu opens is ignored: let the menu see the pad at rest first
    await pad.hold(BTN.A); // confirms Continue, and stays down
    await expect(page.locator('#overlay')).toBeHidden();
    await frames(page, 20);
    await expect(banner).toHaveAttribute('data-kind', 'ready');
    await expect(page.locator('#r-flip')).toHaveAttribute('data-state', 'ground');

    await pad.release(BTN.A);
    await pad.hold(BTN.A);
    await expect(banner).toBeHidden(); // launched by the jump
    await pad.release(BTN.A);
  });

  // Fixed in AXIS-06. The keydown handler used to store the key even when `event.repeat` was true,
  // so a key dropped by the pause came back with the next auto-repeat event, without a new press.
  test('a key still auto-repeating after the pause does not bring its action back', async ({ page }) => {
    await startPractice(page);
    const chipsOn = page.locator('#g-chips .chip.on');
    await page.keyboard.down('KeyQ');
    await expect(chipsOn).toHaveCount(1);
    await blurWindow(page);
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await frames(page, 10);
    await expect(chipsOn).toHaveCount(0);
    await page.evaluate(() => {
      const seen: boolean[] = [];
      (window as unknown as { __repeats: boolean[] }).__repeats = seen;
      window.addEventListener('keydown', (e) => { if (e.code === 'KeyQ') seen.push(e.repeat); }, true);
    });
    await page.keyboard.down('KeyQ'); // same key, never released: the browser sends keydown with repeat = true
    expect(await page.evaluate(() => (window as unknown as { __repeats: boolean[] }).__repeats)).toEqual([true]);
    await frames(page, 10);
    await expect(chipsOn).toHaveCount(0, { timeout: 2000 });
    // Letting go and pressing again is a new press.
    await page.keyboard.up('KeyQ');
    await page.keyboard.down('KeyQ');
    await expect(chipsOn).toHaveCount(1);
    await page.keyboard.up('KeyQ');
  });

  test('blur outside play changes nothing: menu, settings, and an already paused game', async ({ page }) => {
    await blurWindow(page);
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();

    await act(page, 'menu', 'settings').click();
    await blurWindow(page);
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();

    await startPractice(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await blurWindow(page);
    await setTabHidden(page, true);
    await setTabHidden(page, false);
    await expect(page.locator('#overlay .msg.warn')).toHaveCount(0); // the player's own pause keeps no "lost focus" line
    await act(page, 'overlay', 'close').click(); // one pause to close, not three
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#practice .panel')).toBeVisible();
  });
});
