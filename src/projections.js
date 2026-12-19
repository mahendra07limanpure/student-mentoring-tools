import { effectiveStatus } from './sessions.js';

export const toStudentSummary = (student) => ({
  student_id: student.student_id,
  name: student.name,
  grade: student.grade,
  coach_id: student.coach_id,
  status: student.status,
});

export const toSession = (session) => ({
  session_id: session.session_id,
  student_id: session.student_id,
  type: session.type,
  mentor_name: session.mentor_name,
  start: session.start,
  duration_min: session.duration_min,
  status: effectiveStatus(session),
  summary: session.summary_for_family === '' || session.summary_for_family == null ? null : session.summary_for_family,
});

const toMilestone = (milestone) => ({
  milestone_id: milestone.milestone_id,
  title: milestone.title,
  status: milestone.status,
  due_date: milestone.due_date,
});

const toGoal = (goal) => ({
  goal_id: goal.goal_id,
  title: goal.title,
  milestones: goal.milestones.map(toMilestone),
});

export const toRoadmap = (roadmap, studentId) => ({
  student_id: studentId,
  updated_at: roadmap.updated_at,
  goals: roadmap.goals.map(toGoal),
});

export const toProgressEntry = (entry, studentId, date) => ({
  log_id: entry.log_id,
  student_id: studentId,
  date,
  text: entry.text,
});

export const toTask = (task) => ({
  task_id: task.task_id,
  student_id: task.student_id,
  coach_id: task.coach_id,
  reason: task.reason,
});

export const toFeedback = (feedback) => ({
  feedback_id: feedback.feedback_id,
  student_id: feedback.student_id,
});

export const toFaq = (faq) => ({
  faq_id: faq.faq_id,
  question: faq.question,
  answer: faq.answer,
  updated_at: faq.updated_at,
});
