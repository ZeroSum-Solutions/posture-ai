import { z } from 'zod'

const feedbackSchema = z.object({
  submission_id: z.string().uuid(),
  type: z.enum(['bug', 'usability', 'idea', 'other']),
  severity: z.enum(['blocking', 'major', 'minor', 'note']),
  summary: z.string().trim().min(5).max(160),
  details: z.string().trim().min(10).max(4000),
  reproduction_steps: z.string().trim().max(2000).optional(),
  route: z.string().max(500).regex(/^\/[A-Za-z0-9/_-]*$/, 'Route must be a path without a query or fragment.'),
}).strict()

export type FeedbackSubmission = z.infer<typeof feedbackSchema>

const feedbackTriageSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['new', 'triaged', 'planned', 'done', 'duplicate', 'wont_fix']),
  priority: z.enum(['p0', 'p1', 'p2', 'p3']).nullable().optional(),
  triage_notes: z.string().trim().max(4000).nullable().optional(),
  issue_reference: z.string().trim().max(500).nullable().optional(),
}).strict()

export type FeedbackTriage = z.infer<typeof feedbackTriageSchema>

export type FeedbackValidation =
  | Readonly<{ ok: true; value: FeedbackSubmission }>
  | Readonly<{ ok: false; error: string }>

const CREDENTIAL_LIKE = [
  /\bbearer\s+[a-z0-9._~-]{12,}/i,
  /\beyj[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+\b/i,
  /\bpassword\s*[:=]/i,
  /\btotp\b.{0,24}\bsecret\b/i,
]
const FORBIDDEN_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export function validateFeedbackSubmission(input: unknown): FeedbackValidation {
  const parsed = feedbackSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid feedback submission.' }
  }
  const text = [parsed.data.summary, parsed.data.details, parsed.data.reproduction_steps ?? ''].join('\n')
  if (FORBIDDEN_CONTROL.test(text)) {
    return { ok: false, error: 'Feedback contains unsupported control characters.' }
  }
  if (CREDENTIAL_LIKE.some((pattern) => pattern.test(text))) {
    return { ok: false, error: 'Remove password, token, or other credential-like text before submitting.' }
  }
  return { ok: true, value: parsed.data }
}

export function validateFeedbackTriage(input: unknown):
  | Readonly<{ ok: true; value: FeedbackTriage }>
  | Readonly<{ ok: false; error: string }> {
  const parsed = feedbackTriageSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid feedback triage.' }
  const text = [parsed.data.triage_notes ?? '', parsed.data.issue_reference ?? ''].join('\n')
  if (FORBIDDEN_CONTROL.test(text) || CREDENTIAL_LIKE.some((pattern) => pattern.test(text))) {
    return { ok: false, error: 'Remove credential-like or unsupported text before saving.' }
  }
  return { ok: true, value: parsed.data }
}
