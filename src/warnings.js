// A progress log can contradict the roadmap. When a log newer than the roadmap
// mentions a milestone and says the opposite of its status, the roadmap reports a
// warning instead of quietly presenting either version as the truth.

// Words that say a piece of work is not finished, including the negated forms a
// coach actually writes ("not submitted yet", "hasn't started", "still pending").
const STILL_OPEN =
  /(still|pending|yet to|hasn't|has not|haven't|incomplete|in progress|behind|waiting|not (yet |being )?(started|submitted|done|finished|complete[d]?))/i;
const FINISHED = /(completed|finished|done|submitted|delivered|signed off|closed)/i;

const statusDisagrees = (milestoneStatus, text) => {
  if (milestoneStatus === 'done') {
    return STILL_OPEN.test(text);
  }
  return FINISHED.test(text) && !STILL_OPEN.test(text);
};

const mentions = (text, title) => text.toLowerCase().includes(title.toLowerCase());

/**
 * @param roadmap the roadmap row, with its updated_at date
 * @param entries [{ log_id, date, text }] with dates already normalised to YYYY-MM-DD
 */
export function roadmapWarnings(roadmap, entries) {
  const later = entries.filter((entry) => entry.date !== null && entry.date > roadmap.updated_at);
  const warnings = [];
  for (const goal of roadmap.goals) {
    for (const milestone of goal.milestones) {
      for (const entry of later) {
        if (!mentions(entry.text, milestone.title) || !statusDisagrees(milestone.status, entry.text)) {
          continue;
        }
        warnings.push({
          milestone_id: milestone.milestone_id,
          milestone_title: milestone.title,
          roadmap_status: milestone.status,
          log_id: entry.log_id,
          log_date: entry.date,
          log_text: entry.text,
          message: `The roadmap shows "${milestone.title}" as ${milestone.status}, but the progress log from ${entry.date} says: ${entry.text} Check which is right before telling the user it is ${milestone.status}.`,
        });
      }
    }
  }
  return warnings;
}
