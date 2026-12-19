import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));
const ACTION_LOG = fileURLToPath(new URL('../actions_log.jsonl', import.meta.url));

export const FILES = {
  students: 'students.json',
  parents: 'parents.json',
  coaches: 'coaches.json',
  roadmaps: 'roadmaps.json',
  sessions: 'sessions.json',
  progressLogs: 'progress_logs.json',
  faqs: 'faqs.json',
  meta: 'meta.json',
};

let state = null;

const readJson = async (file) => JSON.parse(await readFile(DATA_DIR + file, 'utf8'));

const loadFromDisk = async () => {
  const entries = await Promise.all(
    Object.entries(FILES).map(async ([key, file]) => [key, await readJson(file)]),
  );
  return Object.fromEntries(entries);
};

const emptyState = (data) => ({ ...data, sequences: { task: 0, feedback: 0 }, actions: [] });

/** The original dataset and an empty action log: the state every test starts from. */
export async function reset() {
  state = emptyState(await loadFromDisk());
  await writeFile(ACTION_LOG, '');
}

const readLog = async () => {
  try {
    const text = await readFile(ACTION_LOG, 'utf8');
    return text
      .split('\n')
      .filter((line) => line.trim() !== '')
      .flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
};

const highestId = (actions, key, prefix) =>
  actions.reduce((highest, action) => {
    const value = action[key];
    if (typeof value !== 'string' || !value.startsWith(prefix)) {
      return highest;
    }
    const number = Number(value.slice(prefix.length));
    return Number.isInteger(number) && number > highest ? number : highest;
  }, 0);

/**
 * Start up on the data as submitted, then replay the action log so reschedules
 * and id counters survive a restart. Only an explicit POST /reset wipes it.
 */
export async function bootstrap() {
  const data = await loadFromDisk();
  const actions = await readLog();
  state = emptyState(data);
  for (const action of actions) {
    state.actions.push(action);
    if (action.action === 'reschedule_session' && typeof action.new_start === 'string') {
      const session = state.sessions.find((row) => row.session_id === action.session_id);
      if (session !== undefined) {
        session.start = action.new_start;
      }
    }
  }
  state.sequences.task = highestId(actions, 'task_id', 'T-');
  state.sequences.feedback = highestId(actions, 'feedback_id', 'FB-');
}

export function db() {
  if (state === null) {
    throw new Error('store is not loaded; call bootstrap() or reset() first');
  }
  return state;
}

export function nextSequence(name) {
  const sequences = db().sequences;
  sequences[name] += 1;
  return sequences[name];
}

export async function logAction(entry) {
  db().actions.push(entry);
  await appendFile(ACTION_LOG, `${JSON.stringify(entry)}\n`);
}
