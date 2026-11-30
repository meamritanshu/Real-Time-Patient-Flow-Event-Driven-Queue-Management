/**
 * Dynamic ETA Engine using Weighted Moving Average (WMA)
 */

/**
 * Calculate Weighted Moving Average (WMA) for consultation durations.
 * Specified weights: [0.1, 0.2, 0.3, 0.4] for the last 4 consultations.
 * @param {Array<number>} durations - Rolling window array of recent consultation durations in minutes (max 5)
 * @returns {number} WMA in minutes (rounded to 1 decimal place, minimum 1 min)
 */
export const calculateWMA = (durations) => {
  if (!durations || durations.length === 0) {
    return 10.0; // Default baseline 10 minutes
  }

  // Take the last 4 consultations (most recent last)
  const recent4 = durations.slice(-4);
  const targetWeights = [0.1, 0.2, 0.3, 0.4];

  if (recent4.length === 4) {
    let wma = 0;
    for (let i = 0; i < 4; i++) {
      wma += recent4[i] * targetWeights[i];
    }
    return Math.max(1.0, Math.round(wma * 10) / 10);
  }

  // If fewer than 4 items, normalize weights across available entries
  const availableCount = recent4.length;
  const rawWeights = targetWeights.slice(-availableCount);
  const sumWeights = rawWeights.reduce((acc, curr) => acc + curr, 0);

  let wma = 0;
  for (let i = 0; i < availableCount; i++) {
    const normalizedWeight = rawWeights[i] / sumWeights;
    wma += recent4[i] * normalizedWeight;
  }

  return Math.max(1.0, Math.round(wma * 10) / 10);
};

export const READY_TOKEN_STATUSES = Object.freeze(['EMERGENCY', 'CHECKED_IN']);

const MINUTE = 60_000;

// Condition on the visit still being in progress. A small sample cannot support
// a tail estimate, so use the usual countdown with a positive overrun fallback.
const remainingActiveMinutes = (active, wma, recentDurations, now) => {
  if (!active) return 0;
  const startedAt = active.consultationStartTime
    ? new Date(active.consultationStartTime).getTime()
    : NaN;
  if (!Number.isFinite(startedAt) || startedAt > now) return wma;

  const elapsed = (now - startedAt) / MINUTE;
  const longerVisits = recentDurations.filter(duration => Number.isFinite(duration) && duration > elapsed);
  if (longerVisits.length >= 2) {
    const remainingTotal = longerVisits.reduce((total, duration) => total + duration - elapsed, 0);
    return Math.max(0.1, remainingTotal / longerVisits.length);
  }
  return Math.max(1, wma - elapsed, wma * 0.25);
};

/** Forecast the sorted ready queue; reservations have no live position. */
export const calculateQueueETAs = ({
  waitingTokens, currentlyServing, wma, queueStatus, recentDurations = [], now = Date.now(),
}) => {
  const isQueuePaused = queueStatus === 'PAUSED';
  const activeRemaining = remainingActiveMinutes(currentlyServing, wma, recentDurations, now);
  return waitingTokens.filter(token => READY_TOKEN_STATUSES.includes(token.status)).map((token, tokensAhead) => {
    const estimatedWaitMinutes = isQueuePaused ? null : Math.round((tokensAhead * wma + activeRemaining) * 10) / 10;
    return {
      ...(token.toObject ? token.toObject() : token),
      tokensAhead,
      estimatedWaitMinutes,
      projectedTime: estimatedWaitMinutes === null ? null : new Date(now + estimatedWaitMinutes * MINUTE).toISOString(),
      isQueuePaused,
    };
  });
};
