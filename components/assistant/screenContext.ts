export interface ScreenContext {
  /** Plain name of the screen, shown in the panel. */
  label: string
  suggestions: readonly string[]
}

const SCREENS: ReadonlyArray<readonly [RegExp, ScreenContext]> = [
  [/^\/dashboard\/?$/, { label: 'Today', suggestions: ['What needs my attention today?', 'Which clients are due for a rescan?'] }],
  [/^\/clients\/new\/?$/, { label: 'New client', suggestions: ['What do I need to add a client?', 'How does consent work?'] }],
  [/^\/clients\/[^/]+\/edit\/?$/, { label: 'Edit client', suggestions: ['Which details are used in screening?', 'How does consent work?'] }],
  [/^\/clients\/[^/]+\/?$/, { label: 'Client record', suggestions: ['Summarize this client record.', 'What changed since the last screening?', 'What should I do next for this client?'] }],
  [/^\/clients\/?$/, { label: 'Clients', suggestions: ['How do I add a client?', 'Which clients are due for a rescan?'] }],
  [/^\/assessments\/[^/]+\/?$/, { label: 'Assessment results', suggestions: ['Explain these findings in plain words.', 'Which finding should I review first?', 'How confident is this screening?'] }],
  [/^\/workouts\/manual(\/|$)/, { label: 'Routines', suggestions: ['How do I build a routine?', 'How do I share a routine with a client?'] }],
  [/^\/workouts\/[^/]+\/?$/, { label: 'Workout', suggestions: ['Why are these exercises here?', 'How do I adjust this workout?'] }],
  [/^\/workouts\/?$/, { label: 'Workouts', suggestions: ['How are workouts built from a screening?', 'Where are my saved routines?'] }],
  [/^\/exercises(\/|$)/, { label: 'Exercise library', suggestions: ['How do I find an exercise for a muscle?', 'How do I add an exercise to a routine?'] }],
  [/^\/muscles(\/|$)/, { label: 'Muscle guide', suggestions: ['What does this muscle do?', 'Which findings relate to this muscle?'] }],
  [/^\/settings(\/|$)/, { label: 'Profile and settings', suggestions: ['How is client data protected?', 'Where do I change my account details?'] }],
]

const FALLBACK: ScreenContext = {
  label: 'This page',
  suggestions: ['What can I do on this screen?', 'How do I start a screening?'],
}

export function screenContext(pathname: string): ScreenContext {
  return SCREENS.find(([pattern]) => pattern.test(pathname))?.[1] ?? FALLBACK
}
