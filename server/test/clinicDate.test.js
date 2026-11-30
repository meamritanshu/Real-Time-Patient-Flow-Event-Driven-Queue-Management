import test from 'node:test';
import assert from 'node:assert/strict';
import { getClinicDateString } from '../src/utils/clinicDate.js';

test('the clinic day follows the clinic time zone', () => {
  const moment = new Date('2026-01-01T19:00:00Z');

  assert.equal(getClinicDateString(moment, 'Asia/Kolkata'), '2026-01-02');
  assert.equal(getClinicDateString(moment, 'UTC'), '2026-01-01');
});

test('the clinic day is always YYYY-MM-DD', () => {
  for (const timeZone of ['Asia/Kolkata', 'UTC', 'America/New_York']) {
    assert.match(getClinicDateString(new Date('2026-03-09T02:30:00Z'), timeZone), /^\d{4}-\d{2}-\d{2}$/, timeZone);
  }
});
