-- The directory's 'Score decreased' filter and its chip count compared the last
-- two scores even when different scoring engines produced them. A decrease now
-- counts only when both trimmed scoring_engine_version values are non-empty and
-- equal. Signatures, return columns, grants and SECURITY INVOKER are unchanged.

CREATE OR REPLACE FUNCTION public.list_owned_clients_page(
  p_search text,
  p_snapshot_at timestamptz,
  p_after_at timestamptz DEFAULT NULL,
  p_after_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 51,
  p_filter text DEFAULT 'all'
)
RETURNS TABLE (
  id uuid,
  first_name text,
  last_name text,
  date_of_birth date,
  created_at timestamptz,
  last_scan_at timestamptz,
  last_assessment_id uuid,
  last_grade text,
  last_score numeric,
  previous_score numeric,
  awaiting_review boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    c.id,
    c.first_name,
    c.last_name,
    c.date_of_birth,
    c.created_at,
    h.last_scan_at,
    h.last_assessment_id,
    h.last_grade,
    h.last_score,
    h.previous_score,
    -- Any completed scan still unsigned puts the client in the review queue, not
    -- just the most recent one. Scoping this to the latest scan would let an older
    -- unsigned scan sit in the dashboard queue while vanishing from this filter.
    EXISTS (
      SELECT 1
      FROM public.assessments AS pending
      WHERE pending.client_id = c.id
        AND pending.status = 'complete'
        AND pending.practitioner_approved = false
        AND pending.assessed_at <= p_snapshot_at
    ) AS awaiting_review
  FROM public.clients AS c
  -- Only the two most recent completed scans matter: one for the current grade,
  -- the other for the delta. LIMIT 2 keeps this bounded per row and the ordering
  -- matches the (client_id, practitioner_id, assessed_at DESC, id DESC) index.
  LEFT JOIN LATERAL (
    SELECT
      (pg_catalog.array_agg(t.assessed_at ORDER BY t.assessed_at DESC, t.id DESC))[1] AS last_scan_at,
      (pg_catalog.array_agg(t.id ORDER BY t.assessed_at DESC, t.id DESC))[1] AS last_assessment_id,
      (pg_catalog.array_agg(t.grade ORDER BY t.assessed_at DESC, t.id DESC))[1] AS last_grade,
      (pg_catalog.array_agg(t.overall_score ORDER BY t.assessed_at DESC, t.id DESC))[1] AS last_score,
      (pg_catalog.array_agg(t.overall_score ORDER BY t.assessed_at DESC, t.id DESC))[2] AS previous_score,
      (pg_catalog.array_agg(pg_catalog.btrim(t.scoring_engine_version) ORDER BY t.assessed_at DESC, t.id DESC))[1] AS last_engine,
      (pg_catalog.array_agg(pg_catalog.btrim(t.scoring_engine_version) ORDER BY t.assessed_at DESC, t.id DESC))[2] AS previous_engine
    FROM (
      SELECT
        a.id,
        a.assessed_at,
        a.overall_grade::text AS grade,
        a.overall_score,
        a.scoring_engine_version
      FROM public.assessments AS a
      WHERE a.client_id = c.id
        AND a.status = 'complete'
        AND a.assessed_at <= p_snapshot_at
      ORDER BY a.assessed_at DESC, a.id DESC
      LIMIT 2
    ) AS t
  ) AS h ON TRUE
  WHERE c.practitioner_id = (SELECT auth.uid())
    AND c.archived_at IS NULL
    AND c.deleted_at IS NULL
    AND c.created_at <= p_snapshot_at
    AND (
      p_after_at IS NULL
      OR c.created_at < p_after_at
      OR (c.created_at = p_after_at AND c.id < p_after_id)
    )
    AND (
      p_search = ''
      OR c.first_name ILIKE p_search || '%'
      OR c.last_name ILIKE p_search || '%'
      OR pg_catalog.concat_ws(' ', c.first_name, c.last_name) ILIKE p_search || '%'
      OR pg_catalog.concat_ws(' ', c.last_name, c.first_name) ILIKE p_search || '%'
    )
    AND (
      p_filter IS NULL
      OR p_filter = 'all'
      -- Scored but not signed off, matching the dashboard queue's definition.
      OR (p_filter = 'needs_review' AND EXISTS (
        SELECT 1
        FROM public.assessments AS pending
        WHERE pending.client_id = c.id
          AND pending.status = 'complete'
          AND pending.practitioner_approved = false
          AND pending.assessed_at <= p_snapshot_at
      ))
      -- Deviation score moved toward zero against the previous scan. Scores from
      -- different or unrecorded scoring engines are not comparable.
      OR (p_filter = 'improving' AND h.previous_score IS NOT NULL AND h.last_score < h.previous_score
        AND h.last_engine <> '' AND h.last_engine = h.previous_engine)
      -- No scan in six weeks, including a client who has never been scanned.
      OR (p_filter = 'overdue' AND (h.last_scan_at IS NULL OR h.last_scan_at < p_snapshot_at - INTERVAL '42 days'))
    )
  ORDER BY c.created_at DESC, c.id DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 51)
$$;

REVOKE ALL ON FUNCTION public.list_owned_clients_page(text, timestamptz, timestamptz, uuid, integer, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_owned_clients_page(text, timestamptz, timestamptz, uuid, integer, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.owned_client_directory_summary(p_snapshot_at timestamptz)
RETURNS TABLE (
  total bigint,
  needs_review bigint,
  improving bigint,
  overdue bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH latest AS (
    SELECT
      c.id,
      h.last_scan_at,
      h.last_score,
      h.previous_score,
      h.last_engine,
      h.previous_engine,
      EXISTS (
        SELECT 1
        FROM public.assessments AS pending
        WHERE pending.client_id = c.id
          AND pending.status = 'complete'
          AND pending.practitioner_approved = false
          AND pending.assessed_at <= p_snapshot_at
      ) AS awaiting_review
    FROM public.clients AS c
    LEFT JOIN LATERAL (
      SELECT
        (pg_catalog.array_agg(t.assessed_at ORDER BY t.assessed_at DESC, t.id DESC))[1] AS last_scan_at,
        (pg_catalog.array_agg(t.overall_score ORDER BY t.assessed_at DESC, t.id DESC))[1] AS last_score,
        (pg_catalog.array_agg(t.overall_score ORDER BY t.assessed_at DESC, t.id DESC))[2] AS previous_score,
        (pg_catalog.array_agg(pg_catalog.btrim(t.scoring_engine_version) ORDER BY t.assessed_at DESC, t.id DESC))[1] AS last_engine,
        (pg_catalog.array_agg(pg_catalog.btrim(t.scoring_engine_version) ORDER BY t.assessed_at DESC, t.id DESC))[2] AS previous_engine
      FROM (
        SELECT a.id, a.assessed_at, a.overall_score, a.scoring_engine_version
        FROM public.assessments AS a
        WHERE a.client_id = c.id
          AND a.status = 'complete'
          AND a.assessed_at <= p_snapshot_at
        ORDER BY a.assessed_at DESC, a.id DESC
        LIMIT 2
      ) AS t
    ) AS h ON TRUE
    WHERE c.practitioner_id = (SELECT auth.uid())
      AND c.archived_at IS NULL
      AND c.deleted_at IS NULL
      AND c.created_at <= p_snapshot_at
  )
  SELECT
    pg_catalog.count(*) AS total,
    pg_catalog.count(*) FILTER (WHERE latest.awaiting_review) AS needs_review,
    pg_catalog.count(*) FILTER (
      WHERE latest.previous_score IS NOT NULL AND latest.last_score < latest.previous_score
        AND latest.last_engine <> '' AND latest.last_engine = latest.previous_engine
    ) AS improving,
    pg_catalog.count(*) FILTER (
      WHERE latest.last_scan_at IS NULL
        OR latest.last_scan_at < p_snapshot_at - INTERVAL '42 days'
    ) AS overdue
  FROM latest
$$;

REVOKE ALL ON FUNCTION public.owned_client_directory_summary(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owned_client_directory_summary(timestamptz) TO authenticated;
