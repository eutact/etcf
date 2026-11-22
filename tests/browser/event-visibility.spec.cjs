const {test, expect} = require('@playwright/test');
const now = new Date('2026-11-16T19:00:00Z');
const event = {
  title: 'November 2026 - Tamil Mass', date: '2026-11-14',
  description: 'Our community Mass', time: '7 PM', venue: 'Community church',
  image: {asset: {url: '/images/events/Jan_2025.jpg'}},
  calendarStartTime: '20261114T180000', calendarEndTime: '20261114T220000',
};

async function setup(context, page, data = event) {
  const state = {event: data, fail: false, requests: 0, urls: []};
  await page.clock.install({time: now});
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['localhost', '127.0.0.1'].includes(url.hostname)) return route.continue();
    if (!url.hostname.endsWith('.sanity.io')) return route.abort();
    const query = url.searchParams.get('query') || '';
    if (query.includes('eventCard')) {
      state.requests++;
      state.urls.push(url);
      if (state.fail) return route.fulfill({status: 503, body: '{}'});
    }
    return route.fulfill({contentType: 'application/json',
      headers: {'Access-Control-Allow-Origin': '*'},
      body: JSON.stringify({result: query.includes('eventCard') ? state.event : query.includes('tickerCard') ? [] : null}),
    });
  });
  await page.goto('/');
  await page.waitForFunction(() => document.querySelector('#event-card')?.dataset.state);
  return state;
}

test('past events stay visible with correct date, poster and no legacy migration', async ({context, page}) => {
  const state = await setup(context, page);
  await expect(page.locator('#event-title')).toHaveText(event.title);
  await expect(page.locator('#event-date')).toHaveText('Saturday, November 14, 2026');
  await expect(page.locator('#event-empty')).toBeHidden();
  await expect(page.locator('#event-image')).toHaveAttribute('src', event.image.asset.url);
  await expect(page.locator('#event-section h2')).toHaveText('Featured Event');
  expect(state.urls.every(url => url.hostname === 'xx91ckl7.api.sanity.io')).toBe(true);
  // The installed v5 SDK does not serialize the perspective config. The query
  // explicitly excludes drafts and unpublished release versions as well.
  expect(state.urls[0].searchParams.get('query')).toContain('path("drafts.**")');
  expect(state.urls[0].searchParams.get('query')).toContain('path("versions.**")');
});
test('the off switch hides details and disables the reminder', async ({context, page}) => {
  await setup(context, page, {...event, active: false});
  await expect(page.locator('#event-details')).toBeHidden();
  await expect(page.locator('#event-empty')).toBeVisible();
  await expect(page.locator('#reminder-button')).toBeDisabled();
});
test('a schedule starts and stops on an already open page without a reload', async ({context, page}) => {
  await setup(context, page, {...event, visibilityMode: 'scheduled',
    showFrom: '2026-11-16T12:00:10-07:00', showUntil: '2026-11-16T12:00:20-07:00'});
  await expect(page.locator('#event-empty')).toBeVisible();
  await page.clock.runFor(10000);
  await expect(page.locator('#event-title')).toBeVisible();
  await expect(page.locator('#reminder-button')).toBeEnabled();
  await page.clock.runFor(10000);
  await expect(page.locator('#event-details')).toBeHidden();
  await expect(page.locator('#event-empty')).toBeVisible();
  await expect(page.locator('#reminder-button')).toBeDisabled();
});
test('published edits, off and on are picked up without reloading', async ({context, page}) => {
  const state = await setup(context, page);
  state.event = {...event, title: 'December Tamil Mass'};
  await page.clock.runFor(60000);
  await expect(page.locator('#event-title')).toHaveText('December Tamil Mass');
  state.event = {...state.event, active: false};
  await page.clock.runFor(60000);
  await expect(page.locator('#event-empty')).toBeVisible();
  state.event.active = true;
  await page.clock.runFor(60000);
  await expect(page.locator('#event-title')).toBeVisible();
});
test('manual mode ignores an old schedule and long future timers do not overflow', async ({context, page}) => {
  const state = await setup(context, page, {...event, visibilityMode: 'always', showUntil: '2000-01-01T00:00:00Z'});
  await expect(page.locator('#event-title')).toBeVisible();
  state.event = {...event, visibilityMode: 'scheduled', showFrom: '2099-01-01T00:00:00Z'};
  await page.clock.runFor(60000);
  await expect(page.locator('#event-empty')).toBeVisible();
  const count = state.requests;
  await page.clock.runFor(1000);
  expect(state.requests).toBe(count);
});
test('transient API errors preserve the event but still honor its scheduled stop', async ({context, page}) => {
  const state = await setup(context, page, {...event, visibilityMode: 'scheduled', showUntil: '2026-11-16T19:01:10Z'});
  state.fail = true;
  await page.clock.runFor(60000);
  await expect(page.locator('#event-title')).toBeVisible();
  await page.clock.runFor(10000);
  await expect(page.locator('#event-empty')).toBeVisible();
});
test('returning to a cached page refreshes the published controls', async ({context, page}) => {
  const state = await setup(context, page);
  state.event = {...event, active: false};
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true})));
  await expect(page.locator('#event-empty')).toBeVisible();
});
test('missing or invalid schedules show a safe empty state', async ({context, page}) => {
  const state = await setup(context, page, null);
  await expect(page.locator('#event-empty')).toBeVisible();
  state.event = {...event, visibilityMode: 'scheduled', showFrom: 'invalid'};
  await page.clock.runFor(60000);
  await expect(page.locator('#event-empty')).toBeVisible();
});
