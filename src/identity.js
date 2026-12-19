import { forbidden, notFound } from './errors.js';
import { db } from './store.js';

/**
 * Data normalisation only: some rows are written against a lower-cased id.
 * It is never used to look up the caller or the student they named, because an
 * id only identifies somebody when it matches exactly.
 */
export const normalizeId = (value) => value.trim().toUpperCase();

const findById = (rows, key, id) => rows.find((row) => row[key] === id);

export const findStudent = (studentId) => findById(db().students, 'student_id', studentId);

const scopeOf = (role, id, students) => {
  switch (role) {
    case 'teen':
      return findById(students, 'student_id', id) === undefined ? null : [id];
    case 'parent':
      return findById(db().parents, 'parent_id', id) === undefined
        ? null
        : students.filter((student) => student.parent_ids.includes(id)).map((student) => student.student_id);
    case 'coach':
      return findById(db().coaches, 'coach_id', id) === undefined
        ? null
        : students.filter((student) => student.coach_id === id).map((student) => student.student_id);
    default:
      return null;
  }
};

export function resolveCaller({ callerId, role }) {
  const scope = scopeOf(role, callerId, db().students);
  if (scope === null) {
    throw forbidden(`The caller "${callerId}" is not a known ${role} in Alcovia, so no data can be shown.`);
  }
  return { role, id: callerId, scope };
}

export function requireStudent(studentId) {
  const student = findStudent(studentId);
  if (student === undefined) {
    throw notFound(`There is no student with id "${studentId}".`);
  }
  return student;
}
