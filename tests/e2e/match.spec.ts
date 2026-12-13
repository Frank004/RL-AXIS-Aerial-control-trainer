import { test, expect } from '../helpers/fixtures.ts';
import { act, clickUntilResultCloses, openApp, sampleText, setShortTimer, startMatch, waitForResult } from '../helpers/app.ts';
import { frames } from '../helpers/gamepad.ts';
import { en } from '../helpers/i18n.ts';

test.describe('match', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await setShortTimer(page);
  });

  test('ten rounds to the summary, with review and retry on the way', async ({ page }) => {
    test.setTimeout(300_000); // ten rounds of 2 s plus countdowns in real time: about 50 s, more on a loaded machine
    await startMatch(page);
    await expect(page.locator('#h-score')).toHaveText('0');
    await expect(page.locator('#h-banner')).toContainText(`${en('hud.round')} 1`);
    await expect(page.locator('#padpanel .pad')).toBeVisible();

    for (let n = 1; n <= 10; n++) {
      await waitForResult(page);
      await expect(page.locator('#h-round')).toHaveText(`${n}/10`);
      const card = page.locator('#result .card');
      await expect(card.locator('.verdict')).toHaveText(new RegExp(`^(${en('res.hit')}|${en('res.miss')})$`));
      await expect(card.locator('#th-you')).toBeVisible();
      await expect(card.locator('#th-target')).toBeVisible();
      await expect(act(page, 'result', 'next')).toHaveText(en(n === 10 ? 'res.finish' : 'res.next'));
      await expect(act(page, 'result', 'next')).toBeFocused();

      if (n === 1) {
        // ---- review of the attempt ----
        await act(page, 'result', 'review').click();
        const review = page.locator('#review');
        await expect(review.locator('h2')).toHaveText(en('rev.title'));
        await expect(page.locator('#result .card')).toBeHidden();
        await expect(page.locator('#hud .hud-top')).toBeHidden();
        await expect(page.locator('#rv-view-a')).toBeVisible();
        await expect(page.locator('#rv-view-b')).toBeVisible();
        const total = await page.locator('#rv-time').getAttribute('max');
        expect(Number(total)).toBeGreaterThan(0);
        await expect(page.locator('#rv-tick')).toHaveText(`${en('rev.tick')} 0/${total}`);
        await act(page, 'review', 'rev-next').click();
        await act(page, 'review', 'rev-next').click();
        await expect(page.locator('#rv-tick')).toHaveText(`${en('rev.tick')} 2/${total}`);
        await act(page, 'review', 'rev-prev').click();
        await expect(page.locator('#rv-tick')).toHaveText(`${en('rev.tick')} 1/${total}`);
        await act(page, 'review', 'rev-from').click();
        await expect(page.locator('#rv-from')).toHaveText(en('rev.fromTick', 1));
        const play = page.locator('#rv-play');
        await play.click();
        await expect(play).toHaveText(en('rev.pause'));
        await expect(page.locator('#rv-tick')).not.toHaveText(`${en('rev.tick')} 1/${total}`);
        await play.click();
        await expect(play).toHaveText(en('rev.play'));
        const [a, b] = await sampleText(page, '#rv-tick', 10);
        expect(b).toBe(a); // paused playback stays put
        await expect(page.locator('#rv-err-a')).toHaveText(/^\d+\.\d°$/);
        await expect(page.locator('#rv-final-b')).toHaveText(/^\d+\.\d\d°$/);
        await act(page, 'review', 'rev-done').click();
        await expect(review).toBeHidden();
        await expect(page.locator('#result .card')).toBeVisible();

        // ---- retry replays the same round and does not move the counter ----
        await clickUntilResultCloses(page, 'retry');
        await expect(page.locator('#h-round')).toHaveText('1/10');
        await waitForResult(page);
      }
      await clickUntilResultCloses(page, 'next');
    }

    const summary = page.locator('#summary');
    await expect(summary.locator('.card')).toBeVisible();
    await expect(summary.locator('h2')).toHaveText(en('sum.title'));
    await expect(summary.locator('header .dim')).toHaveText(`${en('level.easy')} · ${en('mode.learn')} · 2.0 s`);
    await expect(summary.locator('.tiles .tile')).toHaveCount(6);
    await expect(summary.locator('.tiles .tile').first().locator('b')).toHaveText(/^\d+\/10$/);
    await expect(summary.locator('.rounds > div')).toHaveCount(10);
    await expect(page.locator('#hud .hud-top')).toBeHidden();
    await expect(act(page, 'summary', 'again')).toBeFocused();
    const seed = await summary.locator('p.msg .num').first().innerText();
    expect(seed).toMatch(/^\d+$/);

    // "Same poses" starts a new match from the first round.
    await act(page, 'summary', 'repeat').click();
    await expect(page.locator('#h-round')).toHaveText('1/10');
    await expect(summary.locator('.card')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await act(page, 'overlay', 'menu').click();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#hud .hud-top')).toBeHidden();
  });

  test('pause stops the clock; restart and a difficulty change begin a new match', async ({ page }) => {
    await startMatch(page);
    await expect(page.locator('#h-banner')).not.toContainText(en('hud.ready')); // countdown over, clock running
    const running = await sampleText(page, '#h-clock', 10);
    expect(running[1]).not.toBe(running[0]);

    await act(page, 'hud', 'pause').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    const frozen = await sampleText(page, '#h-clock');
    expect(frozen[1]).toBe(frozen[0]);

    await act(page, 'overlay', 'restart').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#h-round')).toHaveText('1/10');
    await expect(page.locator('#h-banner')).toContainText(en('hud.ready'));

    await page.keyboard.press('Escape');
    await act(page, 'overlay', 'difficulty').click();
    await expect(page.locator('#overlay .msg.warn')).toHaveText(en('pause.diffNote'));
    await act(page, 'overlay', 'set-level', 'hard').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#h-round')).toHaveText('1/10');
    await page.keyboard.press('Escape');
    await expect(act(page, 'overlay', 'difficulty').locator('.val')).toHaveText(en('level.hard'));
  });

  test('an endless run ends on the third miss and shows its board', async ({ page }) => {
    await act(page, 'menu', 'endless').click();
    await expect(page.locator('#h-lives')).toHaveText('●●●');
    await expect(page.locator('#h-level')).toHaveText(en('level.easy'));
    // Nobody is flying: every pose is missed. Not luck: an easy pose is generated at least 40° away
    // from the car (SEP in core/rounds.ts) and the pass zone is 18°.
    await expect(page.locator('#h-lives')).toHaveText('●●○', { timeout: 15_000 });
    const summary = page.locator('#summary');
    await expect(summary.locator('.card')).toBeVisible({ timeout: 20_000 });
    await expect(summary.locator('h2')).toHaveText(en('sum.endless'));
    await expect(summary.locator('.tiles .tile').first().locator('b')).toHaveText('0/3');
    await expect(summary.locator('p.msg').first()).toHaveText(en('sum.emptyBoard'));
    await expect(act(page, 'summary', 'repeat')).toHaveCount(0);
    await act(page, 'summary', 'menu').click();
    await expect(page.locator('#menu')).toBeVisible();
  });

  test('ball touches start from their setup overlay and end in their own summary', async ({ page }) => {
    await act(page, 'menu', 'touch').click();
    await act(page, 'overlay', 'touch-go').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#h-touch')).not.toBeEmpty();
    await expect(page.locator('#h-balltag')).toBeVisible();
    const summary = page.locator('#summary');
    await expect(summary.locator('.card')).toBeVisible({ timeout: 30_000 });
    await expect(summary.locator('h2')).toHaveText(en('sum.touch'));
    await frames(page);
    await page.keyboard.press('Escape'); // Escape on a summary takes its back button
    await expect(page.locator('#menu')).toBeVisible();
  });
});
