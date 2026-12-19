import { z } from 'zod';

export const studentIdSchema = () =>
  z
    .string()
    .trim()
    .min(1)
    .max(20)
    .describe('The student_id of the student, e.g. "ST001". Get it from list_students when you do not already know it.');
