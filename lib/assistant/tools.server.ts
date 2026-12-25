import { z } from 'zod'
import { approvedClinicalExercises } from '@/lib/clinical-content/catalog'
import { compareOverallScores, compareSeverityPercentages, comparisonDecisionText } from '@/lib/comparison/policy'
import {
  SCREENING_CAPTURE_SELECT,
  screenFindingsForDerivedUse,
} from '@/lib/training/screening/derivedUse'
import type {
  PersistedScreeningAssessmentRow,
  PersistedScreeningCaptureRow,
  PersistedScreeningFindingRow,
} from '@/lib/training/screening/screeningContext'
import {
  assessmentAlias,
  clientAlias,
  day,
  findAssessment,
  listAssessments,
  type AgentContext,
  type AssessmentRecord,
  type AssistantScreen,
} from './context.server'
import type { AssistantProposal } from './contracts'

/** Every tool reads. There is deliberately no tool that writes. */

const NOT_FOUND = { error: 'not_found' } as const

const SCREEN_HELP: Record<AssistantScreen, string> = {
  dashboard: 'Dashboard: an overview of recent clients and screening activity, with shortcuts to start work.',
  client_list: 'Clients: search the client list, open a client, or add a new one.',
  new_client: 'New client: enter client details and record consent before any scan.',
  client: 'Client: assessment history, comparison of two assessments, and the button to start a new scan.',
  edit_client: 'Edit client: change client details, or archive the client.',
  new_scan: 'New scan: pick a client, then capture front, side and back views for screening.',
  assessment_results: 'Assessment results: recorded screening measurements, approval, the report, and building a workout.',
  workouts: 'Workouts: build a guided workout from an approved assessment, share it, and review saved workouts.',
  manual_workouts: 'Manual workouts: assemble a routine by hand.',
  workout_detail: 'Workout: play through a saved guided workout.',
  exercise_library: 'Exercise library: browse the authored exercises.',
  muscle_library: 'Muscle library: browse muscles and how they relate to screening findings.',
  strength_training: 'Strength training: training programs and sessions.',
  settings: 'Settings: practice and account settings.',
  other: 'This screen has no assistant help entry.',
}

/** Database text is admitted only when it looks like a short code. */
function code(value: unknown): string | null {
  return typeof value === 'string' && /^[a-z0-9_. -]{1,32}$/i.test(value) ? value : null
}

function finite(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number.NaN
  return Number.isFinite(number) ? Math.round(number * 10) / 10 : null
}

function resolve(context: AgentContext, alias: string, kind: 'client' | 'assessment'): string | undefined {
  const entry = context.aliases.get(alias)
  if (!entry) return undefined
  // A typed name that means exactly one active client still resolves.
  if (kind === 'client' && entry.kind === 'name' && entry.candidates.length === 1) return entry.candidates[0]
  return entry.kind === kind && entry.id ? entry.id : undefined
}

function summary(context: AgentContext, assessment: AssessmentRecord) {
  return {
    assessment: assessmentAlias(context, assessment),
    date: day(assessment.assessed_at),
    status: code(assessment.status),
    approved: assessment.practitioner_approved === true,
  }
}

export async function describeCurrentPage(context: AgentContext) {
  const { screen, record } = context.page
  const base = { screen, help: SCREEN_HELP[screen] }
  if (!record) return base
  if (record.kind === 'client') {
    const client = context.clients.get(record.id)
    return client ? { ...base, client: clientAlias(context, client) } : { ...base, record: 'not_available' }
  }
  if (record.kind === 'assessment') {
    const assessment = await findAssessment(context, record.id)
    if (!assessment) return { ...base, record: 'not_available' }
    return {
      ...base,
      ...summary(context, assessment),
      client: clientAlias(context, context.clients.get(assessment.client_id)!),
    }
  }
  const { data, error } = await context.db
    .from('workout_sessions')
    .select('id, client_id, created_at, status')
    .eq('id', record.id)
    .eq('practitioner_id', context.practitionerId)
    .maybeSingle()
  if (error) throw new Error('assistant_read_failed')
  const client = data ? context.clients.get(String(data.client_id)) : undefined
  if (!data || !client) return { ...base, record: 'not_available' }
  return {
    ...base,
    workout: context.aliases.add('workout', String(data.id), `workout from ${day(data.created_at)}`),
    client: clientAlias(context, client),
    created: day(data.created_at),
    status: code(data.status),
  }
}

async function loadFindings(context: AgentContext, assessment: AssessmentRecord) {
  const scoped = (table: string, columns: string) => context.db
    .from(table)
    .select(columns)
    .eq('assessment_id', assessment.id)
    .eq('practitioner_id', context.practitionerId)
  const [findings, captures] = await Promise.all([
    scoped('assessment_findings', '*'),
    scoped('captures', SCREENING_CAPTURE_SELECT),
  ])
  if (findings.error || captures.error) throw new Error('assistant_read_failed')
  // The same boundary reports and workouts use before a measurement is shown.
  return screenFindingsForDerivedUse({
    expectedSubjectId: assessment.client_id,
    assessment: assessment as unknown as PersistedScreeningAssessmentRow,
    captures: (captures.data ?? []) as unknown as PersistedScreeningCaptureRow[],
    findings: (findings.data ?? []) as unknown as PersistedScreeningFindingRow[],
  })
}

async function completeAssessment(context: AgentContext, alias: string) {
  const id = resolve(context, alias, 'assessment')
  const assessment = id ? await findAssessment(context, id) : undefined
  return assessment
}

const aliasSchema = z.string().max(40)

interface Tool {
  readonly input: z.ZodTypeAny
  readonly run: (context: AgentContext, input: never) => Promise<unknown>
  readonly usage: string
}

function tool<Schema extends z.ZodTypeAny>(
  usage: string,
  input: Schema,
  run: (context: AgentContext, input: z.infer<Schema>) => Promise<unknown>,
): Tool {
  return { usage, input, run: run as Tool['run'] }
}

export const TOOLS: Readonly<Record<string, Tool>> = {
  describe_current_page: tool('{} - the screen the practitioner is on', z.object({}).strict(), describeCurrentPage),
  find_clients: tool(
    '{"name"?: "name_1"} - clients matching a typed name alias, or a few of the client list',
    z.object({ name: aliasSchema.optional() }).strict(),
    async (context, input) => {
      const entry = input.name ? context.aliases.get(input.name) : undefined
      if (input.name && !entry) return NOT_FOUND
      const ids = entry
        ? (entry.kind === 'client' ? [entry.id] : entry.candidates)
        : [...context.clients.keys()]
      const clients = ids.flatMap((id) => context.clients.get(id) ?? []).slice(0, 10)
      return { total: ids.length, clients: clients.map((client) => context.aliases.add('client', client.id, `${client.firstName} ${client.lastName}`.trim())) }
    },
  ),
  get_client_summary: tool(
    '{"client": "client_1"} - that client\'s recent assessments, newest first',
    z.object({ client: aliasSchema }).strict(),
    async (context, input) => {
      const id = resolve(context, input.client, 'client')
      const client = id ? context.clients.get(id) : undefined
      if (!client) return NOT_FOUND
      const assessments = await listAssessments(context, client.id)
      return {
        client: clientAlias(context, client),
        assessments: assessments.map((assessment) => summary(context, assessment)),
      }
    },
  ),
  get_assessment_findings: tool(
    '{"assessment": "assessment_1"} - recorded screening measurements',
    z.object({ assessment: aliasSchema }).strict(),
    async (context, input) => {
      const assessment = await completeAssessment(context, input.assessment)
      if (!assessment) return NOT_FOUND
      if (assessment.status !== 'complete') return { ...summary(context, assessment), findings: 'analysis_not_complete' }
      const screened = await loadFindings(context, assessment)
      return {
        ...summary(context, assessment),
        // Same rule as the results screen for showing the score.
        overallScore: screened.screeningContext.scanUse === 'descriptive' ? finite(assessment.overall_score) : null,
        findings: screened.descriptiveFindings.length === 0
          ? 'no_available_measurements'
          : screened.descriptiveFindings.slice(0, 16).map((finding) => ({
              finding: finding.label,
              degrees: finite(finding.deviation),
              direction: code(finding.direction),
              severityPercent: finite(finding.severity_pct),
              zone: finding.zone,
              view: finding.view_used,
              borderline: finding.borderline === true,
            })),
      }
    },
  ),
  compare_assessments: tool(
    '{"earlier": "assessment_2", "later": "assessment_1"} - changes between two assessments of one client',
    z.object({ earlier: aliasSchema, later: aliasSchema }).strict(),
    async (context, input) => {
      const [prior, current] = await Promise.all([
        completeAssessment(context, input.earlier),
        completeAssessment(context, input.later),
      ])
      if (!prior || !current || prior.client_id !== current.client_id) return NOT_FOUND
      if (prior.status !== 'complete' || current.status !== 'complete') return { error: 'analysis_not_complete' }
      const [before, after] = await Promise.all([loadFindings(context, prior), loadFindings(context, current)])
      const versions = {
        currentEngineVersion: current.scoring_engine_version,
        priorEngineVersion: prior.scoring_engine_version,
        currentAssessedAt: current.assessed_at,
        priorAssessedAt: prior.assessed_at,
      }
      const earlier = new Map(before.descriptiveFindings.map((finding) => [finding.imbalance_key, finding]))
      const available = before.screeningContext.scanUse === 'descriptive' && after.screeningContext.scanUse === 'descriptive'
      return {
        earlier: summary(context, prior),
        later: summary(context, current),
        overall: comparisonDecisionText(compareOverallScores({
          ...versions,
          current: available ? current.overall_score : null,
          prior: available ? prior.overall_score : null,
        }), 'overall'),
        findings: after.descriptiveFindings.slice(0, 16).map((finding) => {
          const previous = earlier.get(finding.imbalance_key)
          return {
            finding: finding.label,
            earlierPercent: finite(previous?.severity_pct),
            laterPercent: finite(finding.severity_pct),
            change: comparisonDecisionText(compareSeverityPercentages({
              ...versions,
              current: finding.severity_pct,
              prior: previous?.severity_pct,
              currentUnit: finding.unit,
              priorUnit: previous?.unit,
            }), 'finding'),
          }
        }),
      }
    },
  ),
  list_workouts: tool(
    '{"client": "client_1"} - that client\'s saved workouts',
    z.object({ client: aliasSchema }).strict(),
    async (context, input) => {
      const id = resolve(context, input.client, 'client')
      const client = id ? context.clients.get(id) : undefined
      if (!client) return NOT_FOUND
      // The workout name is practitioner free text, so it is never selected.
      const { data, error } = await context.db
        .from('workout_sessions')
        .select('id, week, capability, status, created_at')
        .eq('client_id', client.id)
        .eq('practitioner_id', context.practitionerId)
        .order('created_at', { ascending: false })
        .limit(10)
      if (error) throw new Error('assistant_read_failed')
      return {
        client: clientAlias(context, client),
        workouts: (data ?? []).map((row) => ({
          workout: context.aliases.add('workout', String(row.id), `workout from ${day(row.created_at)}`),
          created: day(row.created_at),
          week: finite(row.week),
          capability: code(row.capability),
          status: code(row.status),
        })),
      }
    },
  ),
  search_exercise_library: tool(
    '{"query": "neck"} - authored exercises by name, category or finding',
    z.object({ query: z.string().max(60) }).strict(),
    async (context, input) => {
      if (!context.capabilities.exerciseLibrary) return { error: 'library_unavailable' }
      const words = input.query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
      const matches = approvedClinicalExercises(context.access).filter((exercise) => {
        const haystack = `${exercise.name} ${exercise.category} ${exercise.primaryDeviationKeys.join(' ')}`
          .toLowerCase().replace(/_/g, ' ')
        return words.every((word) => haystack.includes(word))
      })
      return {
        total: matches.length,
        exercises: matches.slice(0, 8).map((exercise) => ({
          name: exercise.name,
          category: exercise.category,
          relatedFindings: exercise.primaryDeviationKeys,
        })),
      }
    },
  ),
  get_app_help: tool('{} - what each screen does', z.object({}).strict(), async () => SCREEN_HELP),
}

export async function runTool(context: AgentContext, name: string, input: unknown): Promise<unknown> {
  if (!Object.hasOwn(TOOLS, name)) return { error: 'unknown_tool' }
  const selected = TOOLS[name]!
  const parsed = selected.input.safeParse(input ?? {})
  if (!parsed.success) return { error: 'invalid_input' }
  return selected.run(context, parsed.data as never)
}

export const proposalRequestSchema = z.object({
  kind: z.enum(['open_client', 'start_scan', 'open_results', 'compare', 'build_workout', 'open_library']),
  target: aliasSchema.optional(),
}).strict()

/** Links are assembled here from a fixed list. Model text never becomes a URL. */
export async function buildProposal(context: AgentContext, request: unknown): Promise<AssistantProposal | undefined> {
  const parsed = proposalRequestSchema.safeParse(request)
  if (!parsed.success) return undefined
  const { kind, target = '' } = parsed.data
  const proposal = (id: string, label: string, description: string, href: string) =>
    ({ id: `${kind}:${id}`.slice(0, 80), label: label.slice(0, 80), description: description.slice(0, 240), href })

  if (kind === 'open_library') {
    return context.capabilities.exerciseLibrary
      ? proposal('library', 'Open exercise library', 'Browse the authored exercises.', '/exercises')
      : undefined
  }
  if (kind === 'open_results' || kind === 'build_workout') {
    const assessment = await completeAssessment(context, target)
    if (!assessment) return undefined
    const date = day(assessment.assessed_at) ?? 'this date'
    if (kind === 'open_results') {
      return proposal(target, 'Open results', `Assessment from ${date}.`, `/assessments/${assessment.id}`)
    }
    if (!context.capabilities.workouts || assessment.status !== 'complete' || !assessment.practitioner_approved) return undefined
    return proposal(target, 'Build workout', `Review and build from the assessment from ${date}.`, `/workouts?assessment_id=${assessment.id}`)
  }
  const id = resolve(context, target, 'client')
  const client = id ? context.clients.get(id) : undefined
  if (!client) return undefined
  const name = `${client.firstName} ${client.lastName}`.trim()
  if (kind === 'open_client') return proposal(target, 'Open client', name, `/clients/${client.id}`)
  if (kind === 'start_scan') {
    return proposal(target, 'Start scan', `New screening scan for ${name}.`, `/assessments/new?client_id=${client.id}`)
  }
  const complete = (await listAssessments(context, client.id)).filter((assessment) => assessment.status === 'complete')
  return complete.length >= 2
    ? proposal(target, 'Compare assessments', `Comparison is on the client screen for ${name}.`, `/clients/${client.id}`)
    : undefined
}
