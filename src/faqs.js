const STOPWORDS = new Set([
  'a', 'about', 'after', 'all', 'am', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'been', 'before', 'can', 'could',
  'did', 'do', 'does', 'for', 'from', 'get', 'got', 'has', 'have', 'how', 'i', 'if', 'in', 'is', 'it', 'its', 'me',
  'my', 'no', 'not', 'of', 'on', 'or', 'our', 'please', 'should', 'so', 'tell', 'than', 'that', 'the', 'their',
  'them', 'there', 'they', 'this', 'to', 'us', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why',
  'will', 'with', 'would', 'you', 'your',
]);

// A query word that means the same as a word the FAQs actually use.
const SYNONYMS = new Map([
  ['move', 'reschedule'],
  ['moves', 'reschedule'],
  ['moved', 'reschedule'],
  ['moving', 'reschedule'],
  ['postpone', 'reschedule'],
  ['postponed', 'reschedule'],
  ['postponement', 'reschedule'],
  ['rescheduled', 'reschedule'],
  ['rescheduling', 'reschedule'],
  ['refunds', 'refund'],
  ['refunded', 'refund'],
  ['cancel', 'cancellation'],
  ['cancelled', 'cancellation'],
  ['canceled', 'cancellation'],
]);

// At least this share of the query's words must appear in an entry, so one
// shared word can never drag in an unrelated answer.
const MIN_COVERAGE = 0.6;

const normalizeQuestion = (question) =>
  question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const tokensOf = (text) =>
  text
    .toLowerCase()
    .replace(/['\u2019]s\b/g, ' ')
    .replace(/\bmoney\s*back\b/g, ' refund ')
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token))
    .map((token) => SYNONYMS.get(token) ?? token);

const wordsOf = (text) => new Set(tokensOf(text));

const countMatches = (tokens, text) => {
  const words = wordsOf(text);
  return tokens.filter((token) => words.has(token)).length;
};

const coverageOf = (faq, tokens) => {
  const words = new Set([...wordsOf(faq.question), ...wordsOf(faq.answer)]);
  const distinct = new Set(tokens);
  const matched = [...distinct].filter((token) => words.has(token)).length;
  return matched / distinct.size;
};

const scoreOf = (faq, tokens) => {
  const question = countMatches(tokens, faq.question) * 3;
  const answer = countMatches(tokens, faq.answer);
  const questionWords = ` ${tokensOf(faq.question).join(' ')} `;
  const queryWords = ` ${tokens.join(' ')} `;
  const phrase = tokens.length > 0 && questionWords.includes(queryWords) ? 5 : 0;
  return question + answer + phrase;
};

/** An answer that has been rewritten replaces the older version of the same question. */
export function withoutSuperseded(faqs) {
  const newest = new Map();
  for (const faq of faqs) {
    const key = normalizeQuestion(faq.question);
    const kept = newest.get(key);
    if (kept === undefined || faq.updated_at > kept.updated_at) {
      newest.set(key, faq);
    }
  }
  return faqs.filter((faq) => newest.get(normalizeQuestion(faq.question)) === faq);
}

export function rankFaqs(faqs, query) {
  const tokens = tokensOf(query);
  return withoutSuperseded(faqs)
    .map((faq) => ({ faq, score: scoreOf(faq, tokens), coverage: coverageOf(faq, tokens) }))
    .filter((entry) => entry.score > 0 && entry.coverage >= MIN_COVERAGE)
    .sort((left, right) => {
      if (left.score !== right.score) {
        return right.score - left.score;
      }
      const updated = right.faq.updated_at.localeCompare(left.faq.updated_at);
      return updated !== 0 ? updated : left.faq.faq_id.localeCompare(right.faq.faq_id);
    })
    .map((entry) => entry.faq);
}
