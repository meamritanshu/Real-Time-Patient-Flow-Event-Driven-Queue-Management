export const TOKEN_STATUS = Object.freeze({
  BOOKED: 'BOOKED',
  CHECKED_IN: 'CHECKED_IN',
  WAITING: 'WAITING',
  CALLED: 'CALLED',
  IN_CONSULTATION: 'IN_CONSULTATION',
  COMPLETED: 'COMPLETED',
  NO_SHOW: 'NO_SHOW',
  CANCELLED: 'CANCELLED',
});

export const TOKEN_STATUSES = Object.freeze(Object.values(TOKEN_STATUS));

export const TRANSITIONS = Object.freeze({
  BOOKED: Object.freeze(['CHECKED_IN', 'WAITING', 'NO_SHOW', 'CANCELLED']),
  CHECKED_IN: Object.freeze(['WAITING', 'NO_SHOW', 'CANCELLED']),
  WAITING: Object.freeze(['CALLED', 'NO_SHOW', 'CANCELLED']),
  CALLED: Object.freeze(['IN_CONSULTATION', 'NO_SHOW', 'WAITING']),
  IN_CONSULTATION: Object.freeze(['COMPLETED', 'WAITING']),
  NO_SHOW: Object.freeze(['WAITING']),
  COMPLETED: Object.freeze([]),
  CANCELLED: Object.freeze([]),
});

export const INITIAL_STATUSES = Object.freeze(['BOOKED', 'WAITING']);

export const ACTIVE_SLOT_STATUSES = Object.freeze(['CALLED', 'IN_CONSULTATION']);

export const TERMINAL_STATUSES = Object.freeze(['COMPLETED', 'CANCELLED']);

export const TRIAGE_LEVEL = Object.freeze({
  EMERGENCY: 'EMERGENCY',
  URGENT: 'URGENT',
  ROUTINE: 'ROUTINE',
});

export const PRIORITY_SCORE = Object.freeze({
  EMERGENCY: 100,
  URGENT: 50,
  ROUTINE: 0,
});

export const QUEUE_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  CLOSED: 'CLOSED',
});
