import { z } from 'zod'

/**
 * Wire contract between the assistant panel and POST /api/assistant.
 *
 * The browser sends only what the practitioner typed and where they are. It
 * never sends record content: the server rebuilds context from the database
 * under the signed-in practitioner's authority.
 */
export const ASSISTANT_MAX_MESSAGE_LENGTH = 2_000
export const ASSISTANT_MAX_HISTORY = 12

export const assistantHistoryMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4_000),
}).strict()

export const assistantRequestSchema = z.object({
  message: z.string().trim().min(1).max(ASSISTANT_MAX_MESSAGE_LENGTH),
  history: z.array(assistantHistoryMessageSchema).max(ASSISTANT_MAX_HISTORY),
  page: z.object({ pathname: z.string().startsWith('/').max(512) }).strict(),
}).strict()

/**
 * The assistant cannot write. A proposal is a link to the existing screen where
 * the practitioner reviews and confirms the change under that screen's own gates.
 */
export const assistantProposalSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(80),
  description: z.string().min(1).max(240),
  href: z.string().startsWith('/').max(512),
}).strict()

export const assistantSourceSchema = z.object({
  label: z.string().min(1).max(120),
  href: z.string().startsWith('/').max(512),
}).strict()

export const assistantResponseSchema = z.object({
  reply: z.string().min(1).max(6_000),
  sources: z.array(assistantSourceSchema).max(8),
  proposals: z.array(assistantProposalSchema).max(3),
}).strict()

export type AssistantHistoryMessage = z.infer<typeof assistantHistoryMessageSchema>
export type AssistantRequest = z.infer<typeof assistantRequestSchema>
export type AssistantProposal = z.infer<typeof assistantProposalSchema>
export type AssistantSource = z.infer<typeof assistantSourceSchema>
export type AssistantResponse = z.infer<typeof assistantResponseSchema>
