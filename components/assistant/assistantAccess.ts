import { assistantConfiguration } from '@/lib/assistant/config.server'
import type { TrainingServerActor } from '@/lib/training/access/server-actor'

/** Server only. Returns a boolean so no configuration ever reaches the browser. */
export function isAssistantEnabledFor(
  actor: TrainingServerActor,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return actor.ok && actor.actorKind === 'practitioner' && assistantConfiguration(environment) !== undefined
}
