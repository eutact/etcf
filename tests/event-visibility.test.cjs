const test = require('node:test');
const assert = require('node:assert/strict');
const {parse, evaluate} = require('groq-js');
const {eventQuery, eventVisibility} = require('../src/js/event-visibility.cjs');
const now = Date.parse('2026-11-16T19:00:00Z');
const event = {date: '2026-11-14'};

test('an existing past event remains visible with no migration or automatic expiry', () => {
  assert.deepEqual(eventVisibility(event, now), {visible: true, nextChange: null});
  assert.equal(eventVisibility({...event, date: '2000-01-01'}, now).visible, true);
});
test('manual visibility ignores retained schedule values and the event date', () => {
  assert.equal(eventVisibility({...event, visibilityMode: 'always', showUntil: '2000-01-01T00:00:00Z'}, now).visible, true);
});
test('turning off overrides every display mode and no event stays hidden', () => {
  for (const visibilityMode of [undefined, 'always', 'scheduled'])
    assert.deepEqual(eventVisibility({...event, active: false, visibilityMode}, now), {visible: false, nextChange: null});
  assert.equal(eventVisibility(null, now).visible, false);
});
test('a schedule includes its start and excludes its end', () => {
  const scheduled = {...event, visibilityMode: 'scheduled', showFrom: '2026-11-16T12:00:00-07:00', showUntil: '2026-11-16T13:00:00-07:00'};
  assert.deepEqual(eventVisibility(scheduled, now - 1), {visible: false, nextChange: now});
  assert.deepEqual(eventVisibility(scheduled, now), {visible: true, nextChange: now + 3600000});
  assert.equal(eventVisibility(scheduled, now + 3600000 - 1).visible, true);
  assert.deepEqual(eventVisibility(scheduled, now + 3600000), {visible: false, nextChange: null});
});
test('schedules support start-only and stop-only windows', () => {
  const scheduled = {...event, visibilityMode: 'scheduled'};
  assert.deepEqual(eventVisibility({...scheduled, showFrom: '2026-11-16T19:00:00Z'}, now), {visible: true, nextChange: null});
  assert.deepEqual(eventVisibility({...scheduled, showUntil: '2026-11-16T20:00:00Z'}, now), {visible: true, nextChange: now + 3600000});
});
test('invalid or empty schedules fail closed, including API writes bypassing Studio validation', () => {
  const scheduled = {...event, visibilityMode: 'scheduled'};
  for (const data of [
    {}, {showFrom: 'invalid'}, {showUntil: 'invalid'},
    {showFrom: '2026-11-17T00:00:00Z', showUntil: '2026-11-16T00:00:00Z'},
    {showFrom: '2026-11-16T00:00:00Z', showUntil: '2026-11-16T00:00:00Z'},
  ]) assert.equal(eventVisibility({...scheduled, ...data}, now).visible, false);
  assert.equal(eventVisibility({...event, visibilityMode: 'unknown'}, now).visible, false);
});
test('the Edmonton daylight-saving repeated hour is evaluated as exact instants', () => {
  const scheduled = {...event, visibilityMode: 'scheduled', showFrom: '2026-11-01T01:30:00-06:00', showUntil: '2026-11-01T01:30:00-07:00'};
  assert.equal(eventVisibility(scheduled, Date.parse('2026-11-01T08:00:00Z')).visible, true);
  assert.equal(eventVisibility(scheduled, Date.parse('2026-11-01T08:30:00Z')).visible, false);
});

const document = (id, updated, fields = {}) => ({_id: id, _type: 'eventCard', _createdAt: '2025-01-01T00:00:00Z', _updatedAt: updated, ...event, ...fields});
const select = async dataset => (await evaluate(parse(eventQuery), {dataset})).get();
test('the most recently published edit wins even if its document was created earlier', async () => {
  const result = await select([
    document('old', '2026-11-16T00:00:00Z', {title: 'Updated existing document'}),
    document('new', '2026-11-15T00:00:00Z', {_createdAt: '2026-01-01T00:00:00Z', title: 'Newer document'}),
    document('drafts.old', '2099-01-01T00:00:00Z', {title: 'Unpublished draft'}),
    document('versions.release.old', '2099-01-01T00:00:00Z', {title: 'Unpublished release'}),
  ]);
  assert.equal(result.title, 'Updated existing document');
});
test('a hidden or scheduled latest event never brings an older event back', async () => {
  for (const fields of [{active: false}, {visibilityMode: 'scheduled', showFrom: '2099-01-01T00:00:00Z'}]) {
    const result = await select([
      document('previous', '2026-01-01T00:00:00Z', {title: 'Old poster'}),
      document('current', '2026-11-16T00:00:00Z', {title: 'Current poster', ...fields}),
    ]);
    assert.equal(result.title, 'Current poster');
    assert.equal(eventVisibility(result, now).visible, false);
  }
});
test('no published records produces the empty state', async () => {
  assert.equal(await select([document('drafts.only', '2026-11-16T00:00:00Z')]), null);
});
