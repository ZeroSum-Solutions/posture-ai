export interface AssistantConfiguration {
  readonly provider: 'openrouter' | 'deepseek'
  readonly apiKey: string
  readonly model: string
}

/**
 * Off unless POSTURE_ASSISTANT_ENABLED is exactly "1" AND a provider key and
 * model are set. The assistant has its own variables so that configuring the
 * workout builder can never switch it on.
 */
export function assistantConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): AssistantConfiguration | undefined {
  if (environment.POSTURE_ASSISTANT_ENABLED !== '1') return undefined
  const provider = environment.POSTURE_ASSISTANT_PROVIDER
  if (provider !== 'openrouter' && provider !== 'deepseek') return undefined
  const apiKey = environment.POSTURE_ASSISTANT_API_KEY?.trim()
  const model = environment.POSTURE_ASSISTANT_MODEL?.trim()
  if (!apiKey || !model) return undefined
  return { provider, apiKey, model }
}
