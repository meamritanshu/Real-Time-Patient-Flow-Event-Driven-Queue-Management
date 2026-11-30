import { AppError } from '../errors/AppError.js';
import { ACTIVE_SLOT_STATUSES, TERMINAL_STATUSES, TRANSITIONS } from './constants.js';

/**
 * Is moving a token from `from` to `to` allowed?
 *
 * @param {string} from current token status
 * @param {string} to requested token status
 * @returns {boolean}
 */
export const canTransition = (from, to) => {
  const allowed = TRANSITIONS[from];
  if (!allowed) return false;
  if (from === to) return false;
  return allowed.includes(to);
};

/**
 * Assert a status change is legal, or throw.
 *
 * @param {string} from current token status
 * @param {string} to requested token status
 * @throws {AppError} 409 ILLEGAL_TRANSITION
 */
export const assertTransition = (from, to) => {
  if (!canTransition(from, to)) {
    throw new AppError(409, 'ILLEGAL_TRANSITION', `Cannot move token from ${from} to ${to}`, { from, to });
  }
};

/**
 * Does this status occupy the single active consultation slot?
 *
 * @param {string} status token status
 * @returns {boolean}
 */
export const isActiveSlot = (status) => ACTIVE_SLOT_STATUSES.includes(status);

/**
 * Is this status terminal (no outgoing transitions)?
 *
 * @param {string} status token status
 * @returns {boolean}
 */
export const isTerminal = (status) => TERMINAL_STATUSES.includes(status);
