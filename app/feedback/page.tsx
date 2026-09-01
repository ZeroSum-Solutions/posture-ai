'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { usePathname } from 'next/navigation'
import styles from './FeedbackPage.module.css'

type FeedbackRow = {
  id: string
  type: string
  severity: string
  summary: string
  status: string
  route: string
  created_at: string
}

export default function FeedbackPage() {
  const pathname = usePathname() || '/feedback'
  const [rows, setRows] = useState<FeedbackRow[]>([])
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    const response = await fetch('/api/feedback', { cache: 'no-store' })
    if (response.status === 401) {
      window.location.assign('/auth/sign-in')
      return
    }
    const body = await response.json().catch(() => ({})) as { feedback?: FeedbackRow[]; error?: string }
    if (!response.ok) throw new Error(body.error || 'Could not load feedback.')
    setRows(body.feedback ?? [])
  }, [])

  useEffect(() => {
    async function initialLoad() {
      try {
        await load()
      } catch {
        setMessage({ kind: 'error', text: 'Could not load the feedback queue.' })
      } finally {
        setLoading(false)
      }
    }
    void initialLoad()
  }, [load])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSending(true)
    setMessage(null)
    const form = event.currentTarget
    const data = new FormData(form)
    const route = String(data.get('route') || '/').split(/[?#]/, 1)[0] || '/'
    const response = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        submission_id: crypto.randomUUID(),
        type: data.get('type'),
        severity: data.get('severity'),
        summary: data.get('summary'),
        details: data.get('details'),
        reproduction_steps: data.get('reproduction_steps') || undefined,
        route,
      }),
    }).catch(() => null)
    if (!response) {
      setMessage({ kind: 'error', text: 'Network error. Your feedback was not submitted.' })
      setSending(false)
      return
    }
    const body = await response.json().catch(() => ({})) as { error?: string; receipt_id?: string }
    if (!response.ok) {
      setMessage({ kind: 'error', text: body.error || 'Feedback could not be saved.' })
      setSending(false)
      return
    }
    form.reset()
    setMessage({ kind: 'ok', text: `Saved. Receipt ${body.receipt_id?.slice(0, 8) ?? 'recorded'}.` })
    await load().catch(() => undefined)
    setSending(false)
  }

  async function setStatus(id: string, status: string) {
    const response = await fetch('/api/feedback', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, status }),
    })
    if (!response.ok) {
      setMessage({ kind: 'error', text: 'Could not update feedback status.' })
      return
    }
    setRows((current) => current.map((row) => row.id === id ? { ...row, status } : row))
  }

  return (
    <main className={`app-screen ${styles.page}`}>
      <header className={styles.header}>
        <p className="t-kicker">Synthetic beta</p>
        <h1 className="t-headline">Feedback</h1>
        <p className={styles.intro}>Log bugs and iteration ideas as you test. Each entry is tied to this build and your owner account.</p>
      </header>

      <section className={styles.notice} aria-label="Privacy notice">
        <strong>Use synthetic details only.</strong> Do not include a real person’s name, email, image, health information, password, authenticator code, or access token.
      </section>

      <form className={styles.form} onSubmit={submit}>
        <div className={styles.row}>
          <label>Type<select name="type" defaultValue="bug"><option value="bug">Bug</option><option value="usability">Usability</option><option value="idea">Idea</option><option value="other">Other</option></select></label>
          <label>Severity<select name="severity" defaultValue="major"><option value="blocking">Blocking</option><option value="major">Major</option><option value="minor">Minor</option><option value="note">Note</option></select></label>
        </div>
        <label>Short summary<input name="summary" required minLength={5} maxLength={160} placeholder="What happened?" /></label>
        <label>Details<textarea name="details" required minLength={10} maxLength={4000} rows={5} placeholder="Expected behavior and what you saw instead" /></label>
        <label>Steps to reproduce <span>(optional)</span><textarea name="reproduction_steps" maxLength={2000} rows={3} placeholder="1. Open… 2. Select… 3. Observe…" /></label>
        <label>App path<input name="route" required pattern="/[A-Za-z0-9_\/\-]*" defaultValue={pathname} /></label>
        <button type="submit" disabled={sending}>{sending ? 'Saving…' : 'Save feedback'}</button>
        {message && <p className={message.kind === 'ok' ? styles.success : styles.error} role="status">{message.text}</p>}
      </form>

      <section className={styles.queue}>
        <div className={styles.queueHeader}><h2>Your queue</h2><span>{rows.length}</span></div>
        {loading ? <p>Loading…</p> : rows.length === 0 ? <p>No feedback yet.</p> : (
          <ol>{rows.map((row) => <li key={row.id}><div><strong>{row.summary}</strong><span>{row.type} · {row.severity} · {row.route}</span></div><select className={styles.status} aria-label={`Status for ${row.summary}`} value={row.status} onChange={(event) => void setStatus(row.id, event.target.value)}><option value="new">New</option><option value="triaged">Triaged</option><option value="planned">Planned</option><option value="done">Done</option><option value="duplicate">Duplicate</option><option value="wont_fix">Won’t fix</option></select></li>)}</ol>
        )}
      </section>
    </main>
  )
}
