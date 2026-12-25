import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClinicalContentAccess } from '@/lib/clinical-content/policy'
import { createAliasRegistry, createScrubber, fullName, type AliasRegistry, type RosterClient } from './privacy'
import type { AssistantSource } from './contracts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAGE_SIZE = 1_000
const MAX_ROSTER_PAGES = 10

export type AssistantScreen =
  | 'dashboard' | 'client_list' | 'new_client' | 'client' | 'edit_client'
  | 'new_scan' | 'assessment_results' | 'workouts' | 'manual_workouts' | 'workout_detail'
  | 'exercise_library' | 'muscle_library' | 'strength_training' | 'settings' | 'other'

export interface ParsedPage {
  readonly screen: AssistantScreen
  readonly record?: { readonly kind: 'client' | 'assessment' | 'workout'; readonly id: string }
}

const ROUTES: ReadonlyArray<readonly [RegExp, AssistantScreen, ('client' | 'assessment' | 'workout')?]> = [
  [/^\/dashboard$/, 'dashboard'],
  [/^\/clients$/, 'client_list'],
  [/^\/clients\/new$/, 'new_client'],
  [/^\/clients\/([^/]+)$/, 'client', 'client'],
  [/^\/clients\/([^/]+)\/edit$/, 'edit_client', 'client'],
  [/^\/assessments\/new$/, 'new_scan'],
  [/^\/assessments\/([^/]+)$/, 'assessment_results', 'assessment'],
  [/^\/workouts$/, 'workouts'],
  [/^\/workouts\/manual(?:\/[^/]+)?$/, 'manual_workouts'],
  [/^\/workouts\/([^/]+)$/, 'workout_detail', 'workout'],
  [/^\/exercises$/, 'exercise_library'],
  [/^\/muscles(?:\/[^/]+)?$/, 'muscle_library'],
  [/^\/train(?:\/.*)?$/, 'strength_training'],
  [/^\/settings$/, 'settings'],
]

/** The browser's pathname is a hint about where to look, never proof of access. */
export function parsePage(pathname: string): ParsedPage {
  const path = pathname.split(/[?#]/)[0]!.replace(/(.)\/+$/, '$1')
  for (const [pattern, screen, kind] of ROUTES) {
    const match = path.match(pattern)
    if (!match) continue
    if (!kind) return { screen }
    const id = match[1]!
    return UUID.test(id) ? { screen, record: { kind, id: id.toLowerCase() } } : { screen }
  }
  return { screen: 'other' }
}

export interface AssessmentRecord {
  readonly id: string
  readonly client_id: string
  readonly practitioner_id: string
  readonly assessed_at: string | null
  readonly status: string | null
  readonly scoring_engine_version: string | null
  readonly overall_score: number | null
  readonly practitioner_approved: boolean | null
  readonly [column: string]: unknown
}

export const ASSESSMENT_COLUMNS =
  'id, client_id, practitioner_id, assessed_at, status, assessment_type, scoring_engine_version, level_verified, capture_stability, overall_grade, overall_score, practitioner_approved'

export interface AgentContext {
  readonly practitionerId: string
  /** The signed-in practitioner's RLS client. Never service role. */
  readonly db: SupabaseClient
  readonly page: ParsedPage
  readonly access: ClinicalContentAccess
  readonly capabilities: { readonly workouts: boolean; readonly exerciseLibrary: boolean }
  /** Active clients only. The single authority for which records are visible. */
  readonly clients: ReadonlyMap<string, RosterClient>
  readonly aliases: AliasRegistry
  readonly scrub: (text: string) => string
  readonly sources: Map<string, AssistantSource>
}

/**
 * Archived and deleted clients are read here only so their names can be removed
 * from typed text. They never enter `clients`, so nothing about them resolves.
 */
async function loadRoster(db: SupabaseClient, practitionerId: string): Promise<RosterClient[]> {
  const roster: RosterClient[] = []
  for (let page = 0; page < MAX_ROSTER_PAGES; page += 1) {
    const { data, error } = await db
      .from('clients')
      .select('id, first_name, last_name, archived_at, deleted_at')
      .eq('practitioner_id', practitionerId)
      .order('id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
    // Fail closed: without the full list, typed names cannot be removed.
    if (error || !data) throw new Error('assistant_roster_unavailable')
    for (const row of data) {
      roster.push({
        id: String(row.id),
        firstName: String(row.first_name ?? ''),
        lastName: String(row.last_name ?? ''),
        active: !row.archived_at && !row.deleted_at,
      })
    }
    if (data.length < PAGE_SIZE) return roster
  }
  throw new Error('assistant_roster_too_large')
}

export async function buildAgentContext(input: {
  readonly db: SupabaseClient
  readonly practitionerId: string
  readonly pathname: string
  readonly access: ClinicalContentAccess
}): Promise<AgentContext> {
  const roster = await loadRoster(input.db, input.practitionerId)
  const aliases = createAliasRegistry()
  return {
    practitionerId: input.practitionerId,
    db: input.db,
    page: parsePage(input.pathname),
    access: input.access,
    capabilities: {
      workouts: input.access.surfaces.workouts,
      exerciseLibrary: input.access.approvedExerciseSlugs.length > 0,
    },
    clients: new Map(roster.filter((client) => client.active).map((client) => [client.id, client])),
    aliases,
    scrub: createScrubber(roster, aliases),
    sources: new Map(),
  }
}

export function day(value: unknown): string | null {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null
}

export function addSource(context: AgentContext, label: string, href: string): void {
  if (context.sources.size < 8) context.sources.set(href, { label: label.slice(0, 120), href })
}

export function clientAlias(context: AgentContext, client: RosterClient): string {
  addSource(context, fullName(client), `/clients/${client.id}`)
  return context.aliases.add('client', client.id, fullName(client))
}

export function assessmentAlias(context: AgentContext, assessment: AssessmentRecord): string {
  const client = context.clients.get(assessment.client_id)
  const date = day(assessment.assessed_at)
  addSource(
    context,
    `Assessment${date ? ` from ${date}` : ''}${client ? ` for ${fullName(client)}` : ''}`,
    `/assessments/${assessment.id}`,
  )
  return context.aliases.add(
    'assessment',
    assessment.id,
    date ? `assessment from ${date}` : 'that assessment',
  )
}

/** Undefined for another practitioner's, an archived client's or a missing record. */
export async function findAssessment(context: AgentContext, id: string): Promise<AssessmentRecord | undefined> {
  const { data, error } = await context.db
    .from('assessments')
    .select(ASSESSMENT_COLUMNS)
    .eq('id', id)
    .eq('practitioner_id', context.practitionerId)
    .maybeSingle()
  if (error) throw new Error('assistant_read_failed')
  const record = data as unknown as AssessmentRecord | null
  return record && context.clients.has(record.client_id) ? record : undefined
}

export async function listAssessments(context: AgentContext, clientId: string): Promise<AssessmentRecord[]> {
  if (!context.clients.has(clientId)) return []
  const { data, error } = await context.db
    .from('assessments')
    .select(ASSESSMENT_COLUMNS)
    .eq('client_id', clientId)
    .eq('practitioner_id', context.practitionerId)
    .order('assessed_at', { ascending: false })
    .limit(10)
  if (error) throw new Error('assistant_read_failed')
  return (data ?? []) as unknown as AssessmentRecord[]
}
