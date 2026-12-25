/**
 * What may leave the server for the model provider.
 *
 * Records are referred to by per-request aliases. Names of the practitioner's
 * own clients are replaced in typed text and history, as are email addresses,
 * dates, phone numbers, ids and long tokens.
 *
 * Limit, on purpose and worth knowing: any OTHER free text the practitioner
 * types (a symptom, a nickname, the name of someone who is not on their client
 * list, a misspelled name) is sent to the provider as written.
 */

export type AliasKind = 'client' | 'assessment' | 'workout' | 'name'

export interface AliasEntry {
  readonly alias: string
  readonly kind: AliasKind
  /** Record id. Empty for a typed name that did not resolve to one active client. */
  readonly id: string
  /** Text swapped back into the reply. */
  readonly display: string
  /** For a typed name: ids of the active clients it could mean. */
  readonly candidates: readonly string[]
}

export const ALIAS_PATTERN = /\b(?:client|assessment|workout|name)_\d+\b/gi

export function createAliasRegistry() {
  const byAlias = new Map<string, AliasEntry>()
  const byKey = new Map<string, AliasEntry>()
  const counts: Record<AliasKind, number> = { client: 0, assessment: 0, workout: 0, name: 0 }
  return {
    add(kind: AliasKind, id: string, display: string, candidates: readonly string[] = []): string {
      const key = `${kind}:${id || display.toLowerCase()}`
      const existing = byKey.get(key)
      if (existing) return existing.alias
      counts[kind] += 1
      const entry = { alias: `${kind}_${counts[kind]}`, kind, id, display, candidates }
      byKey.set(key, entry)
      byAlias.set(entry.alias, entry)
      return entry.alias
    },
    get(alias: string): AliasEntry | undefined {
      return byAlias.get(alias.toLowerCase())
    },
  }
}

export type AliasRegistry = ReturnType<typeof createAliasRegistry>

export interface RosterClient {
  readonly id: string
  readonly firstName: string
  readonly lastName: string
  readonly active: boolean
}

export function fullName(client: RosterClient): string {
  return `${client.firstName} ${client.lastName}`.trim()
}

/** Lower-cased, accent-free copy of the text plus each character's source offset. */
function fold(text: string): { folded: string; offsets: number[] } {
  let folded = ''
  const offsets: number[] = []
  let offset = 0
  for (const character of text) {
    const plain = character.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[‘’]/g, "'")
    for (let index = 0; index < plain.length; index += 1) offsets.push(offset)
    folded += plain
    offset += character.length
  }
  offsets.push(offset)
  return { folded, offsets }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Every spelling of a client name that should be caught, mapped to its owners. */
function nameForms(roster: readonly RosterClient[]): Array<[string, RosterClient[]]> {
  const forms = new Map<string, Set<RosterClient>>()
  const add = (value: string, client: RosterClient) => {
    const form = fold(value).folded.trim().replace(/\s+/g, ' ')
    if (!form) return
    const owners = forms.get(form) ?? new Set<RosterClient>()
    owners.add(client)
    forms.set(form, owners)
  }
  for (const client of roster) {
    add(fullName(client), client)
    add(`${client.lastName} ${client.firstName}`, client)
    add(`${client.lastName}, ${client.firstName}`, client)
    for (const part of [client.firstName, client.lastName]) {
      for (const piece of [part, ...part.split(/[\s-]+/)]) {
        if (piece.trim().length >= 2) add(piece, client)
      }
    }
  }
  // Longest first, so a full name wins over its parts.
  return [...forms]
    .map(([form, owners]): [string, RosterClient[]] => [form, [...owners]])
    .sort((left, right) => right[0].length - left[0].length)
}

const PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/[^\s<>()[\]]+@[^\s<>()[\]]+/g, '[email]'],
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]'],
  [/\b(?=[\w-]*\d)[\w-]{24,}/g, '[token]'],
  [/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, '[date]'],
  [/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, '[date]'],
  [/\b(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{1,2}(?:st|nd|rd|th)?)?,?\s+(?:19|20)\d{2}\b/gi, '[date]'],
  [/\+?\d[\d\s().-]{6,}\d/g, '[number]'],
]

export function createScrubber(roster: readonly RosterClient[], aliases: AliasRegistry) {
  const forms = nameForms(roster).map(([form, owners]) => ({
    owners,
    pattern: new RegExp(
      `(?<![\\p{L}\\p{N}_])${escapeRegExp(form).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}_])`,
      'gu',
    ),
  }))

  return function scrub(text: string): string {
    // Typed text must not be able to name an alias directly.
    let result = text.replace(ALIAS_PATTERN, 'record')
    for (const [pattern, replacement] of PATTERNS) result = result.replace(pattern, replacement)

    const { folded, offsets } = fold(result)
    const spans: Array<{ start: number; end: number; owners: RosterClient[] }> = []
    for (const { pattern, owners } of forms) {
      for (const match of folded.matchAll(pattern)) {
        const start = offsets[match.index]!
        const end = offsets[match.index + match[0].length]!
        if (spans.every((span) => end <= span.start || start >= span.end)) spans.push({ start, end, owners })
      }
    }
    spans.sort((left, right) => right.start - left.start)
    for (const { start, end, owners } of spans) {
      const active = owners.filter((client) => client.active)
      const only = owners.length === 1 && active.length === 1 ? active[0] : undefined
      const alias = only
        ? aliases.add('client', only.id, fullName(only))
        : aliases.add('name', '', result.slice(start, end), active.map((client) => client.id))
      result = `${result.slice(0, start)}${alias}${result.slice(end)}`
    }
    return result
  }
}
