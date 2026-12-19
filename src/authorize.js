import { forbidden } from './errors.js';

export const canActFor = (caller, studentId) => caller.scope.includes(studentId);

export function requireActFor(caller, studentId) {
  if (!canActFor(caller, studentId)) {
    throw forbidden(
      `The caller ${caller.id} (${caller.role}) is not allowed to act for student ${studentId}.`,
    );
  }
}

export const canReadFaq = (caller, faq) => faq.audience !== 'internal' || caller.role === 'coach';
