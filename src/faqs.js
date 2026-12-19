const STOPWORDS = new Set([
  'a', 'about', 'after', 'all', 'am', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'been', 'before', 'can', 'could',
  'did', 'do', 'does', 'for', 'from', 'get', 'got', 'has', 'have', 'how', 'i', 'if', 'in', 'is', 'it', 'its', 'me',
  'my', 'no', 'not', 'of', 'on', 'or', 'our', 'please', 'should', 'so', 'tell', 'than', 'that', 'the', 'their',
  'them', 'there', 'they', 'this', 'to', 'us', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why',
  'will', 'with', 'would', 'you', 'your',
]);

export const tokensOf = (text) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token !== '' && !STOPWORDS.has(token));

const countMatches = (tokens, text) => {
  const words = new Set(tokensOf(text));
  return tokens.filter((token) => words.has(token)).length;
};

const scoreOf = (faq, tokens) => {
  const question = countMatches(tokens, faq.question) * 3;
  const answer = countMatches(tokens, faq.answer);
  const questionWords = ` ${tokensOf(faq.question).join(' ')} `;
  const queryWords = ` ${tokens.join(' ')} `;
  const phrase = tokens.length > 0 && questionWords.includes(queryWords) ? 5 : 0;
  return question + answer + phrase;
};

export function rankFaqs(faqs, query) {
  const tokens = tokensOf(query);
  return faqs
    .map((faq) => ({ faq, score: scoreOf(faq, tokens) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => {
      if (left.score !== right.score) {
        return right.score - left.score;
      }
      const updated = right.faq.updated_at.localeCompare(left.faq.updated_at);
      return updated !== 0 ? updated : left.faq.faq_id.localeCompare(right.faq.faq_id);
    })
    .map((entry) => entry.faq);
}
