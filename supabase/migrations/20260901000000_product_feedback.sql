-- Privacy-bounded product feedback for authenticated practitioner beta testing.
-- No attachments, client identifiers, capture media, request bodies, or auth
-- material belong in this table.

CREATE TABLE public.product_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id uuid NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('bug', 'usability', 'idea', 'other')),
  severity text NOT NULL CHECK (severity IN ('blocking', 'major', 'minor', 'note')),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 5 AND 160),
  details text NOT NULL CHECK (char_length(details) BETWEEN 10 AND 4000),
  reproduction_steps text CHECK (reproduction_steps IS NULL OR char_length(reproduction_steps) <= 2000),
  route text NOT NULL CHECK (char_length(route) BETWEEN 1 AND 500 AND route ~ '^/[A-Za-z0-9/_-]*$'),
  app_commit text,
  environment text NOT NULL CHECK (environment IN ('production', 'staging', 'local_synthetic', 'unclassified_nonproduction')),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'triaged', 'planned', 'done', 'duplicate', 'wont_fix')),
  priority text CHECK (priority IS NULL OR priority IN ('p0', 'p1', 'p2', 'p3')),
  triage_notes text CHECK (triage_notes IS NULL OR char_length(triage_notes) <= 4000),
  issue_reference text CHECK (issue_reference IS NULL OR char_length(issue_reference) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (practitioner_id, submission_id)
);

CREATE INDEX product_feedback_practitioner_created_idx
  ON public.product_feedback (practitioner_id, created_at DESC);
CREATE INDEX product_feedback_practitioner_status_idx
  ON public.product_feedback (practitioner_id, status, created_at DESC);

ALTER TABLE public.product_feedback ENABLE ROW LEVEL SECURITY;

CREATE POLICY product_feedback_select_own ON public.product_feedback
  FOR SELECT TO authenticated
  USING (
    practitioner_id = auth.uid()
    AND (SELECT private.is_active_aal2_practitioner())
  );

CREATE POLICY product_feedback_insert_own ON public.product_feedback
  FOR INSERT TO authenticated
  WITH CHECK (
    practitioner_id = auth.uid()
    AND status = 'new'
    AND priority IS NULL
    AND triage_notes IS NULL
    AND issue_reference IS NULL
    AND (SELECT private.is_active_aal2_practitioner())
  );

CREATE POLICY product_feedback_update_own ON public.product_feedback
  FOR UPDATE TO authenticated
  USING (
    practitioner_id = auth.uid()
    AND (SELECT private.is_active_aal2_practitioner())
  )
  WITH CHECK (
    practitioner_id = auth.uid()
    AND (SELECT private.is_active_aal2_practitioner())
  );

REVOKE ALL ON public.product_feedback FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.product_feedback TO authenticated;
