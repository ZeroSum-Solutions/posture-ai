import type { DeploymentTier } from '@/lib/staging/environment'

export default function SyntheticEnvironmentBanner({ tier }: { tier: DeploymentTier | 'production' }) {
  if (tier !== 'staging' && tier !== 'local_synthetic') return null
  return (
    <aside className="synthetic-environment-banner" role="status" aria-live="polite">
      <strong>{tier === 'staging' ? 'Synthetic staging' : 'Local synthetic testing'}</strong>
      <span>No real client data. Sign in with your invited owner email, then enter your authenticator code.</span>
    </aside>
  )
}
