import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export type OwnerAccess = Readonly<{
  appUrl: string
  email: string
  password: string
  totpSecret: string
}>

export async function writeOwnerAccessFile(path: string, access: OwnerAccess): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const content = [
    'POSTURE AI - SYNTHETIC TEST DATA ONLY',
    '',
    `Sign-in URL: ${access.appUrl}`,
    `Owner email: ${access.email}`,
    `Password: ${access.password}`,
    `Authenticator setup key: ${access.totpSecret}`,
    '',
    'Routine login:',
    '1. Open the sign-in URL and enter the owner email and password.',
    '2. Enter the 6-digit authenticator code from the TOTP setup key.',
    '3. You should land on the dashboard with the 30-client synthetic profile.',
    '',
    'This file contains disposable local fixture credentials. Keep it local and do not commit it.',
  ].join('\n')
  await writeFile(path, `${content}\n`, { encoding: 'utf8', mode: 0o600 })
  await chmod(path, 0o600)
}

export function ownerAccessSummary(path: string, access: OwnerAccess): string {
  return [
    'Solo synthetic staging is ready.',
    `Open: ${access.appUrl}`,
    `Credentials and authenticator setup: ${path}`,
    'No credential values were printed to the console.',
  ].join('\n')
}
