import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ownerAccessSummary, writeOwnerAccessFile } from './access-card'

const fixture = {
  appUrl: 'http://127.0.0.1:3000/auth/sign-in',
  email: 'qa+prac-typical@example.test',
  password: 'SyntheticPassword123!',
  totpSecret: 'JBSWY3DPEHPK3PXP',
}

describe('solo-owner access card', () => {
  it('writes credentials to an owner-only file with clear login steps', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'posture-access-card-'))
    const path = join(directory, 'solo-owner.txt')
    await writeOwnerAccessFile(path, fixture)

    expect((await stat(path)).mode & 0o777).toBe(0o600)
    const content = await readFile(path, 'utf8')
    expect(content).toContain('SYNTHETIC TEST DATA ONLY')
    expect(content).toContain(fixture.appUrl)
    expect(content).toContain(fixture.email)
    expect(content).toContain(fixture.password)
    expect(content).toContain(fixture.totpSecret)
    expect(content).toContain('Enter the 6-digit authenticator code')
  })

  it('returns a console-safe summary without password or TOTP material', () => {
    const summary = ownerAccessSummary('/private/access.txt', fixture)
    expect(summary).toContain('/private/access.txt')
    expect(summary).toContain(fixture.appUrl)
    expect(summary).not.toContain(fixture.password)
    expect(summary).not.toContain(fixture.totpSecret)
    expect(summary).not.toContain(fixture.email)
  })
})
