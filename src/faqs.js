const STOPWORDS = new Set([
  'a', 'about', 'after', 'all', 'am', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'been', 'before', 'can', 'could',
  'did', 'do', 'does', 'for', 'from', 'get', 'got', 'has', 'have', 'how', 'i', 'if', 'in', 'is', 'it', 'its', 'me',
  'my', 'no', 'not', 'of', 'on', 'or', 'our', 'please', 'should', 'so', 'tell', 'than', 'that', 'the', 'their',
  'them', 'there', 'they', 'this', 'to', 'us', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why',
  'will', 'with', 'would', 'you', 'your',
]);

// A query word that means the same as a word the FAQs actually use. Money words
// are deliberately absent: no FAQ states a price, so "fee" and "cost" must be
// able to return nothing rather than be answered with a payment entry.
const SYNONYMS = new Map([
  ['move', 'reschedule'],
  ['moves', 'reschedule'],
  ['moved', 'reschedule'],
  ['moving', 'reschedule'],
  ['postpone', 'reschedule'],
  ['postponed', 'reschedule'],
  ['postponement', 'reschedule'],
  ['shift', 'reschedule'],
  ['shifts', 'reschedule'],
  ['shifted', 'reschedule'],
  ['shifting', 'reschedule'],
  ['refunds', 'refund'],
  ['refunded', 'refund'],
  ['cancel', 'cancellation'],
  ['cancelled', 'cancellation'],
  ['canceled', 'cancellation'],
]);

// Words whose inflections are not regular enough for the rules below.
const IRREGULAR = new Map([
  ['paused', 'pause'],
  ['pauses', 'pause'],
  ['pausing', 'pause'],
  ['missed', 'miss'],
  ['misses', 'miss'],
  ['missing', 'miss'],
  ['monthly', 'month'],
  ['months', 'month'],
  ['children', 'child'],
  ['times', 'time'],
  ['fees', 'fee'],
  ['rescheduled', 'reschedule'],
  ['reschedules', 'reschedule'],
  ['rescheduling', 'reschedule'],
]);

// Words that describe what every conversation is about, so they never justify a
// match on their own: a query built only from these has no answer.
const GENERIC = new Set(['programm', 'program', 'alcovia', 'session', 'child', 'student', 'mentor', 'coach', 'time', 'parent']);

/** Light stemming, so pause/paused/pausing and miss/missed/misses agree. */
export const stem = (word) => {
  const known = IRREGULAR.get(word);
  if (known !== undefined) {
    return stem(known);
  }
  let stemmed = word;
  if (stemmed.length > 5 && stemmed.endsWith('ing')) {
    stemmed = stemmed.slice(0, -3);
  } else if (stemmed.length > 4 && stemmed.endsWith('ed')) {
    stemmed = stemmed.slice(0, -2);
  } else if (stemmed.length > 3 && stemmed.endsWith('s') && !stemmed.endsWith('ss')) {
    stemmed = stemmed.slice(0, -1);
  }
  return stemmed.length > 3 && stemmed.endsWith('e') ? stemmed.slice(0, -1) : stemmed;
};

const normalize = (word) => stem(SYNONYMS.get(word) ?? word);

export const tokensOf = (text) =>
  text
    .toLowerCase()
    .replace(/['\u2019]s\b/g, ' ')
    .replace(/\bmoney\s*back\b/g, ' refund ')
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token))
    .map(normalize);

const normalizeQuestion = (question) =>
  question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const questionTokensOf = (faq) => new Set(tokensOf(faq.question));

const countMatches = (tokens, text) => {
  const words = new Set(tokensOf(text));
  return tokens.filter((token) => words.has(token)).length;
};

const coverageOf = (faq, tokens) => {
  const words = new Set([...tokensOf(faq.question), ...tokensOf(faq.answer)]);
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

/**
 * The word a query hangs on: the rarest content word that some FAQ actually asks
 * about. "reschedule"/"refund" pin the question down; "session"/"mentor" never do.
 */
const gateTokenOf = (faqs, tokens) => {
  const questions = faqs.map(questionTokensOf);
  const frequency = (token) => questions.filter((words) => words.has(token)).length;
  const candidates = [...new Set(tokens)]
    .filter((token) => !GENERIC.has(token))
    .map((token) => ({ token, count: frequency(token), order: tokens.indexOf(token) }))
    .filter((candidate) => candidate.count > 0);
  if (candidates.length === 0) {
    return null;
  }
  candidates.sort((left, right) => left.count - right.count || left.order - right.order);
  return candidates[0].token;
};

/**
 * A query built only from generic words ("what is the programme") has no strong
 * word to hang on, so it may only reach an entry whose question contains every
 * content word of the query. "the programme cost" therefore still finds nothing.
 */
const genericMatches = (faqs, tokens) => {
  const asked = [...new Set(tokens)];
  if (asked.length === 0) {
    return [];
  }
  return faqs.filter((faq) => {
    const words = questionTokensOf(faq);
    return asked.every((token) => words.has(token));
  });
};

/** How many specific words of an entry's question the query did not mention. */
const unmatchedSpecific = (faq, tokens) => {
  const asked = new Set(tokens);
  return [...questionTokensOf(faq)].filter((word) => !asked.has(word) && !GENERIC.has(word)).length;
};

export function rankFaqs(faqs, query) {
  const tokens = tokensOf(query);
  const entries = withoutSuperseded(faqs);
  const gate = gateTokenOf(entries, tokens);
  const matched = gate === null ? genericMatches(entries, tokens) : entries.filter((faq) => questionTokensOf(faq).has(gate));
  // With no strong word to hang on, the question that asks the least beyond the
  // query comes first: "what does alcovia do" reaches the definition, not a
  // question that merely mentions Alcovia among three other things.
  const specificFirst = gate === null;
  return matched
    .map((faq) => ({
      faq,
      score: scoreOf(faq, tokens),
      coverage: coverageOf(faq, tokens),
      unmatched: unmatchedSpecific(faq, tokens),
    }))
    .sort((left, right) => {
      if (specificFirst && left.unmatched !== right.unmatched) {
        return left.unmatched - right.unmatched;
      }
      if (left.score !== right.score) {
        return right.score - left.score;
      }
      if (left.unmatched !== right.unmatched) {
        return left.unmatched - right.unmatched;
      }
      if (left.coverage !== right.coverage) {
        return right.coverage - left.coverage;
      }
      const updated = right.faq.updated_at.localeCompare(left.faq.updated_at);
      return updated !== 0 ? updated : left.faq.faq_id.localeCompare(right.faq.faq_id);
    })
    .map((entry) => entry.faq);
}
