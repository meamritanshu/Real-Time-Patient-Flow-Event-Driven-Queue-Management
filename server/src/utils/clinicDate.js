import { env } from '../config/env.js';

/**
 * The clinic-local calendar day a moment belongs to.
 *
 * @param {Date} [now] the moment to place on the clinic calendar
 * @param {string} [timeZone] IANA zone of the clinic
 * @returns {string} `YYYY-MM-DD`
 */
export const getClinicDateString = (now = new Date(), timeZone = env.CLINIC_TIMEZONE) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
