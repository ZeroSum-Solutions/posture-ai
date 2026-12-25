/** An error whose message was written for the practitioner and is safe to show. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UserFacingError'
  }
}

/** Runtime errors (fetch, JSON parse, model internals) get the fixed fallback. */
export function errorCopy(error: unknown, fallback: string): string {
  return error instanceof UserFacingError ? error.message : fallback
}
