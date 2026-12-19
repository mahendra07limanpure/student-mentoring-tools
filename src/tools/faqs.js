import { z } from 'zod';
import { defineTool } from './registry.js';
import { db } from '../store.js';
import { resolveCaller } from '../identity.js';
import { canReadFaq } from '../authorize.js';
import { needsClarification } from '../errors.js';
import { rankFaqs, tokensOf } from '../faqs.js';
import { toFaq } from '../projections.js';

defineTool({
  name: 'search_faqs',
  description:
    'Search the Alcovia programme FAQ and return the entries that answer the question, most relevant first, each with its question, answer and the date it was last updated. ' +
    'Use it for general programme questions: sessions and their length, rescheduling and cancellation rules, refunds and payments, the app, workshops, roadmaps, breaks, certificates. ' +
    'Do not use it for anything about one student\'s own data; use the student tools for that. ' +
    'Pass a short natural-language query, for example "how long is a mentor session". ' +
    'When an answer was rewritten, only the newest version is returned: an older answer to the same question is never shown. ' +
    'Internal staff policies are only returned when a coach asks. ' +
    'An empty result list means the FAQs do not cover the question, so say that you do not have an answer for it rather than guessing, ' +
    'and offer to ask the student\'s coach through escalate_to_coach. ' +
    '"needs_clarification" means the query contained no searchable words and a real question is needed.',
  argsSchema: z
    .object({
      query: z
        .string()
        .trim()
        .max(300)
        .describe('The user\'s question or its key words, e.g. "reschedule a session" or "refund policy".'),
    }),
  handler: ({ callerId, role, args }) => {
    const caller = resolveCaller({ callerId, role });
    if (tokensOf(args.query).length === 0) {
      throw needsClarification('The query had no searchable words. Ask the user what they want to know, then search again.');
    }
    const visible = db().faqs.filter((faq) => canReadFaq(caller, faq));
    return { results: rankFaqs(visible, args.query).map(toFaq) };
  },
});
