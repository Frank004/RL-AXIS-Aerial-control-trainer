import { test, expect } from '../helpers/fixtures.ts';
import { openApp } from '../helpers/app.ts';

/** The guard is what makes every other spec fail on an unexpected error, so it is tested too. */
test.describe('console guard', () => {
  test('an unannounced console error fails the test', async ({ page }) => {
    await openApp(page);
    test.fail(true, 'the guard must reject this test'); // from here on: only the guard may fail it
    await page.evaluate(() => console.error('boom: nobody allowed this'));
  });

  test('an uncaught exception fails the test', async ({ page, guard }) => {
    await openApp(page);
    test.fail(true, 'the guard must reject this test'); // from here on: only the guard may fail it
    await page.evaluate(() => { setTimeout(() => { throw new Error('uncaught on purpose'); }, 0); });
    await expect.poll(() => guard.unexpected).toEqual(['pageerror: Error: uncaught on purpose']);
  });

  test('an announced error is recorded as expected and passes', async ({ page, guard }) => {
    guard.allow(/^console\.error: Error: provoked$/);
    await openApp(page);
    await page.evaluate(() => console.error(new Error('provoked')));
    await guard.settled();
    expect(guard.expected).toEqual(['console.error: Error: provoked']);
    expect(guard.unexpected).toEqual([]);
  });
});
