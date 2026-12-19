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

export async function reset() {
  const data = await loadFromDisk();
  state = { ...data, sequences: { task: 0, feedback: 0 } };
  await writeFile(ACTION_LOG, '');
}

export function db() {
  if (state === null) {
    throw new Error('store is not loaded; call reset() first');
  }
  return state;
}

export function nextSequence(name) {
  const sequences = db().sequences;
  sequences[name] += 1;
  return sequences[name];
}

export async function logAction(entry) {
  await appendFile(ACTION_LOG, `${JSON.stringify(entry)}\n`);
}
