import type { AssistantConfiguration } from './config.server'

export interface ProviderMessage {
  readonly role: 'system' | 'user' | 'assistant'
  readonly content: string
}

const MAX_RESPONSE_BYTES = 32_768
const MAX_CONTENT_LENGTH = 12_000

async function readBounded(response: Response): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) return undefined
  const decoder = new TextDecoder()
  let text = ''
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > MAX_RESPONSE_BYTES) {
      void reader.cancel().catch(() => {})
      return undefined
    }
    text += decoder.decode(value, { stream: true })
  }
  return JSON.parse(text + decoder.decode()) as unknown
}

/** One JSON-mode completion. Throws on any provider failure; the text is untrusted. */
export async function requestCompletion(
  messages: readonly ProviderMessage[],
  configuration: AssistantConfiguration,
  dependencies: { readonly fetch: typeof fetch; readonly signal: AbortSignal },
): Promise<string> {
  const deepseek = configuration.provider === 'deepseek'
  const response = await dependencies.fetch(
    deepseek ? 'https://api.deepseek.com/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions',
    {
      method: 'POST',
      signal: dependencies.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${configuration.apiKey}` },
      body: JSON.stringify({
        model: configuration.model,
        max_tokens: 900,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        ...(deepseek
          ? { thinking: { type: 'disabled' } }
          : { reasoning: { effort: 'minimal' }, provider: { data_collection: 'deny' } }),
        messages,
      }),
    },
  )
  if (!response.ok) throw new Error('assistant_provider_status')
  const body = await readBounded(response) as { choices?: Array<{ message?: { content?: unknown } }> } | undefined
  const content = body?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content || content.length > MAX_CONTENT_LENGTH) {
    throw new Error('assistant_provider_response')
  }
  return content
}
