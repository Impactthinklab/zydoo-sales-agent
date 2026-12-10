import Anthropic from '@anthropic-ai/sdk';
import { env } from './env';
import type { Prospect, Settings } from './types';

let client: Anthropic | null = null;
const ai = () => (client ||= new Anthropic({ apiKey: env.anthropicKey() }));

async function structured<T>(system: string, user: string, schema: Record<string, unknown>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await ai().messages.create({
      model: env.anthropicModel(),
      max_tokens: 8000,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { format: { type: 'json_schema', schema }, effort: 'medium' },
    });
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    try {
      return JSON.parse(text) as T;
    } catch (e) {
      lastErr = new Error(`Claude returned incomplete output (stop_reason: ${res.stop_reason}).`);
    }
  }
  throw lastErr;
}

function context(s: Settings) {
  return `PRODUCT\n${s.product_brief}\n\nWEBSITE: ${s.website_url}\n${
    s.booking_url ? `BOOKING LINK FOR CALLS: ${s.booking_url}\n` : ''
  }\nBRAND AND SAFETY RULES (always follow)\n${s.brand_rules}\n\nYou write as ${s.persona_name}, ${s.sender_title} at Zydoo. Never mention discount codes, promotions or prices; a human adds any offer manually. Never mention or name any internal team member. Do not volunteer that you are an AI, but if someone asks directly whether they are talking to a person or a bot, answer honestly that you are Zydoo's AI sales assistant and that the Zydoo team reviews replies.`;
}

function who(p: Prospect) {
  return [
    `Name: ${[p.first_name, p.last_name].filter(Boolean).join(' ') || 'unknown'}`,
    `Company: ${p.company || 'unknown'}`,
    `Title: ${p.title || 'unknown'}`,
    `Country: ${p.country || 'unknown'}`,
    `Segment: ${p.segment}`,
    p.notes ? `Notes: ${p.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

// ---------- Outreach emails ----------

const STEP_BRIEF: Record<number, string> = {
  1: 'First email. Open with a line relevant to their role or company. Then describe Zydoo AI Design Thinking Cards properly: what is in the deck (135 cards, the card categories, the facilitation manual), how the 4-step workshop flow works, and 2-3 concrete benefits for someone like them, with one example of how they could use it. One clear call to action: look at the cards on the website. 150-200 words, short paragraphs.',
  2: 'Follow-up (they have not replied). Add one new angle: a specific use case or workshop scenario relevant to their role, and one benefit not stressed in the first email. Do not repeat the first email. 70-100 words.',
  3: 'Final, polite break-up email. Briefly restate the core value in one sentence, make it easy to say "not now", and leave the door open. 40-60 words.',
};

export type Draft = { subject: string; body: string };

export async function writeOutreach(p: Prospect, s: Settings, step: number, firstSubject?: string | null): Promise<Draft> {
  const system = `${context(s)}\n\nYou write short, personalised B2B/B2C sales emails in plain text. No markdown, no emojis, no images, no placeholders like [Name]. Do not include any sign-off, closing (e.g. "Best,") or name at the end, and no signature, footer or unsubscribe text: those are added automatically. End on the last sentence of the message. Put [LINK] on its own line, once, right after a short lead-in sentence such as "You can see the full deck here:"; it becomes a button. For Segment "company", mention that the deck suits team and enterprise rollouts. Never invent facts about the prospect.`;
  const user = `PROSPECT\n${who(p)}\n\nTASK\n${STEP_BRIEF[step] || STEP_BRIEF[2]}\n${
    firstSubject ? `This continues the thread whose subject is "${firstSubject}". Return that same subject.` : 'Write a subject line under 7 words, specific and not clickbait. Do not add any prefix.'
  }\nStart the body with a greeting using their first name if known.`;
  return structured<Draft>(system, user, {
    type: 'object',
    additionalProperties: false,
    required: ['subject', 'body'],
    properties: { subject: { type: 'string' }, body: { type: 'string' } },
  });
}

// ---------- Replies ----------

export type ReplyAnalysis = {
  classification: 'interested' | 'question' | 'not_interested' | 'unsubscribe' | 'out_of_office' | 'other';
  escalate: boolean;
  escalation_reason: string;
  summary: string;
  draft_needed: boolean;
  draft_subject: string;
  draft_body: string;
};

export async function analyseReply(p: Prospect, s: Settings, thread: string, reply: string): Promise<ReplyAnalysis> {
  const system = `${context(s)}\n\nYou triage replies to Zydoo sales emails and draft a response for the Zydoo team to approve. Rules:\n- classification "unsubscribe" if they ask to stop or be removed in any way.\n- "not_interested" if they decline. draft_needed=false for unsubscribe, not_interested and out_of_office.\n- escalate=true for price negotiation, complaints, legal or privacy requests, partnerships, reseller or enterprise deals, or anything you are unsure about. Still draft a holding reply when escalating.\n- escalate=true for any question about price, discounts or bulk quantities.\n- Draft replies: plain text, warm, specific answers to their questions, under 160 words, no sign-off, name, signature or footer, no invented facts (if you don't know, say you'll confirm). If pointing them to the website, put [LINK] on its own line; it becomes a button.\n- summary: one sentence for the dashboard.`;
  const user = `PROSPECT\n${who(p)}\n\nPREVIOUS EMAILS IN THREAD\n${thread || '(none)'}\n\nTHEIR LATEST REPLY\n${reply}`;
  return structured<ReplyAnalysis>(system, user, {
    type: 'object',
    additionalProperties: false,
    required: ['classification', 'escalate', 'escalation_reason', 'summary', 'draft_needed', 'draft_subject', 'draft_body'],
    properties: {
      classification: { type: 'string', enum: ['interested', 'question', 'not_interested', 'unsubscribe', 'out_of_office', 'other'] },
      escalate: { type: 'boolean' },
      escalation_reason: { type: 'string' },
      summary: { type: 'string' },
      draft_needed: { type: 'boolean' },
      draft_subject: { type: 'string' },
      draft_body: { type: 'string' },
    },
  });
}
