import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition,
  assertTransition,
  isActiveSlot,
  isTerminal,
} from '../src/domain/tokenStateMachine.js';
import {
  TOKEN_STATUSES,
  TRANSITIONS,
  ACTIVE_SLOT_STATUSES,
  TERMINAL_STATUSES,
} from '../src/domain/constants.js';

const expected = {
  BOOKED: ['CHECKED_IN', 'WAITING', 'NO_SHOW', 'CANCELLED'],
  CHECKED_IN: ['WAITING', 'NO_SHOW', 'CANCELLED'],
  WAITING: ['CALLED', 'NO_SHOW', 'CANCELLED'],
  CALLED: ['IN_CONSULTATION', 'NO_SHOW', 'WAITING'],
  IN_CONSULTATION: ['COMPLETED', 'WAITING'],
  NO_SHOW: ['WAITING'],
  COMPLETED: [],
  CANCELLED: [],
};

test('the transition matrix matches the contract for all 64 pairs', () => {
  for (const from of TOKEN_STATUSES) {
    for (const to of TOKEN_STATUSES) {
      const allowed = expected[from].includes(to) && from !== to;
      assert.equal(canTransition(from, to), allowed, `${from} -> ${to}`);
    }
  }
});

test('a status never transitions to itself', () => {
  for (const status of TOKEN_STATUSES) {
    assert.equal(canTransition(status, status), false, status);
  }
});

test('unknown status strings are never allowed', () => {
  assert.equal(canTransition('NOT_A_STATUS', 'WAITING'), false);
  assert.equal(canTransition('BOOKED', 'NOT_A_STATUS'), false);
  assert.equal(canTransition('NOT_A_STATUS', 'NOT_A_STATUS'), false);
});

test('an illegal transition throws 409 ILLEGAL_TRANSITION', () => {
  assert.throws(
    () => assertTransition('COMPLETED', 'WAITING'),
    (error) => error.isAppError === true
      && error.status === 409
      && error.code === 'ILLEGAL_TRANSITION'
      && error.message === 'Cannot move token from COMPLETED to WAITING'
      && error.details.from === 'COMPLETED'
      && error.details.to === 'WAITING',
  );
});

test('a legal transition does not throw', () => {
  assert.doesNotThrow(() => assertTransition('BOOKED', 'CHECKED_IN'));
  assert.doesNotThrow(() => assertTransition('WAITING', 'CALLED'));
  assert.doesNotThrow(() => assertTransition('CALLED', 'IN_CONSULTATION'));
  assert.doesNotThrow(() => assertTransition('IN_CONSULTATION', 'COMPLETED'));
});

test('terminal statuses have no outgoing edges', () => {
  for (const status of TERMINAL_STATUSES) {
    assert.deepEqual(TRANSITIONS[status], [], status);
    assert.equal(isTerminal(status), true, status);
    for (const to of TOKEN_STATUSES) {
      assert.equal(canTransition(status, to), false, `${status} -> ${to}`);
    }
  }
});

test('only called and in-consultation occupy the active slot', () => {
  assert.deepEqual([...ACTIVE_SLOT_STATUSES], ['CALLED', 'IN_CONSULTATION']);
  for (const status of TOKEN_STATUSES) {
    assert.equal(isActiveSlot(status), ACTIVE_SLOT_STATUSES.includes(status), status);
  }
});
