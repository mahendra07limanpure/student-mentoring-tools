import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarDate, formatInIst, isUpcoming, now, parseInstant, toIsoDate } from '../src/time.js';
import { readFile } from 'node:fs/promises';
import { reset } from '../src/store.js';

await reset();

test('now comes from meta.json, not from the system clock', async () => {
  assert.equal(now().toISOString(), '2026-12-21T04:30:00.000Z');
  const meta = JSON.parse(await readFile(new URL('../data/meta.json', import.meta.url), 'utf8'));
  assert.equal(now().getTime(), new Date(meta.now).getTime());
});

test('a UTC timestamp is compared as an instant', () => {
  assert.equal(parseInstant('2026-12-21T06:00:00Z').toISOString(), '2026-12-21T06:00:00.000Z');
  assert.equal(parseInstant('2026-12-21T06:00:00Z') > now(), true, '06:00Z is 11:30 IST, still ahead of 10:00 IST');
  assert.equal(parseInstant('2026-12-21T04:00:00Z') > now(), false);
});

test('a timestamp without a zone is read as India time', () => {
  assert.equal(parseInstant('2026-12-28T17:30:00').toISOString(), '2026-12-28T12:00:00.000Z');
  assert.equal(parseInstant('2026-12-28').toISOString(), '2026-12-27T18:30:00.000Z');
  assert.equal(parseInstant('2026-12-28T17:30:00+05:30').toISOString(), '2026-12-28T12:00:00.000Z');
});

test('nonsense and non-strings are not silently turned into dates', () => {
  for (const value of ['next friday', '', '   ', '2026-13-01T10:00:00Z', '2026-02-30T12:00:00', '2026-02-30T12:00:00Z', '2026-12-28T25:00:00+05:30', '2026-12-28T17:60:00+05:30', '2026-12-28T17:30:00+24:00', null, 42, undefined]) {
    assert.equal(parseInstant(value), null, String(value));
  }
});

test('day-first dates are normalised and impossible dates are refused', () => {
  assert.equal(toIsoDate('17/12/2026'), '2026-12-17');
  assert.equal(toIsoDate('07/12/2026'), '2026-12-07');
  assert.equal(toIsoDate('2026-11-06'), '2026-11-06');
  assert.equal(toIsoDate('2026-02-30'), null);
  assert.equal(toIsoDate('31/02/2026'), null);
  assert.equal(toIsoDate('2026/11/01'), null);
  assert.equal(toIsoDate('yesterday'), null);
});

test('an ISO timestamp keeps its India calendar day', () => {
  assert.equal(toIsoDate('2026-12-20T23:30:00+05:30'), '2026-12-20');
  assert.equal(toIsoDate('2026-12-20T19:00:00Z'), '2026-12-21');
});

test('a start in India time is formatted with the +05:30 offset, at any hour', () => {
  assert.equal(formatInIst(new Date('2026-12-28T12:00:00Z')), '2026-12-28T17:30:00+05:30');
  assert.equal(formatInIst(new Date('2026-12-28T18:30:00Z')), '2026-12-29T00:00:00+05:30');
  assert.equal(calendarDate(new Date('2026-12-28T18:45:00Z')), '2026-12-29');
});

test('upcoming means scheduled and still ahead, nothing else', () => {
  assert.equal(isUpcoming({ status: 'scheduled', start: '2026-12-22T18:00:00+05:30' }), true);
  assert.equal(isUpcoming({ status: 'scheduled', start: '2026-12-15T11:30:00+05:30' }), false);
  assert.equal(isUpcoming({ status: 'completed', start: '2027-01-01T18:00:00+05:30' }), false);
  assert.equal(isUpcoming({ status: 'cancelled', start: '2027-01-01T18:00:00+05:30' }), false);
});
