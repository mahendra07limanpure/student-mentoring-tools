import { now, parseInstant } from './time.js';

/**
 * The status a session is reported with.
 *
 * The data keeps sessions marked "scheduled" after they have started. Reporting
 * them as scheduled would present something untrue, so a scheduled session whose
 * start has passed is reported as "completed" when the mentor wrote a summary
 * for the family, and "unconfirmed" when they did not.
 */
export const effectiveStatus = (session) => {
  if (session.status !== 'scheduled') {
    return session.status;
  }
  const start = parseInstant(session.start);
  if (start === null || start > now()) {
    return 'scheduled';
  }
  const summary = typeof session.summary_for_family === 'string' ? session.summary_for_family.trim() : '';
  return summary === '' ? 'unconfirmed' : 'completed';
};
