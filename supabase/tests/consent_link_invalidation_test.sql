BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(19);

-- A consent grant closes the client's other links, and archived clients cannot
-- gain consent records.
SET LOCAL session_replication_role = replica;
INSERT INTO public.practitioners (id, display_name, access_status, role)
VALUES ('b1000000-0000-4000-8000-000000000001', 'Consent link fixture', 'active', 'practitioner');
SET LOCAL session_replication_role = origin;

-- 1: in-person grant; 2: sibling links; 3: unrelated; 4: archived.
INSERT INTO public.clients (id, practitioner_id, first_name, last_name)
SELECT ('b2000000-0000-4000-8000-00000000000' || n)::uuid,
  'b1000000-0000-4000-8000-000000000001', 'Link', 'Fixture'
FROM generate_series(1, 4) AS n;

-- Token hashes are one repeated hex digit: 1/2 (client 1), 3/4 (client 2),
-- 5 (client 3), 6 (client 4). Token 2 is already used.
INSERT INTO public.consent_tokens (
  client_id, practitioner_id, consent_version, expires_at, consumed_at, token_hash,
  legal_document_id, legal_document_version, legal_document_body_sha256,
  legal_document_effective_at, legal_jurisdiction, legal_product_scope,
  legal_provenance_state
)
SELECT ('b2000000-0000-4000-8000-00000000000' || t.client)::uuid,
  'b1000000-0000-4000-8000-000000000001', 'test-1', clock_timestamp() + interval '1 hour',
  CASE WHEN t.used THEN clock_timestamp() END, repeat(t.digit, 64),
  'subject-consent-test-fixture-v1', 'test-1', repeat('a', 64),
  clock_timestamp() - interval '1 day', 'US', 'us_fitness_wellness_assessment_beta_v1',
  'governed'
FROM (VALUES
  (1, '1', false), (1, '2', true), (2, '3', false), (2, '4', false),
  (3, '5', false), (4, '6', false)
) AS t(client, digit, used);

CREATE FUNCTION pg_temp.remote_grant(p_digit text) RETURNS text LANGUAGE sql AS $$
  SELECT public.record_remote_consent_governed(
    repeat(p_digit, 64), 'subject-consent-test-fixture-v1', 'test-1', repeat('a', 64),
    'Link Fixture', 'self', repeat('b', 64), clock_timestamp()
  );
$$;
CREATE FUNCTION pg_temp.inperson_grant(p_client_id uuid) RETURNS text LANGUAGE sql AS $$
  SELECT public.record_inperson_consent_governed(
    p_client_id, 'b1000000-0000-4000-8000-000000000001',
    'subject-consent-test-fixture-v1', 'test-1', repeat('a', 64),
    clock_timestamp() - interval '1 day', 'US', 'us_fitness_wellness_assessment_beta_v1',
    'Link Fixture', 'self', repeat('b', 64), clock_timestamp()
  );
$$;

SELECT is(pg_temp.inperson_grant('b2000000-0000-4000-8000-000000000001'), 'ok',
  'in-person grant succeeds with a link outstanding');
SELECT is((SELECT count(*) FROM public.consent_tokens WHERE token_hash = repeat('1', 64)),
  0::bigint, 'in-person grant removes the outstanding link');
SELECT is((SELECT count(*) FROM public.consent_tokens WHERE token_hash = repeat('2', 64)),
  1::bigint, 'in-person grant keeps the used link');
SELECT is(pg_temp.remote_grant('1'), 'not_found', 'the earlier link can no longer grant');
SELECT is((SELECT count(*) FROM public.consent_records
  WHERE client_id = 'b2000000-0000-4000-8000-000000000001'), 1::bigint,
  'the in-person enrollment stays the only record');

SELECT is(pg_temp.remote_grant('4'), 'ok', 'one of two links grants');
SELECT is((SELECT count(*) FROM public.consent_tokens WHERE token_hash = repeat('3', 64)),
  0::bigint, 'a remote grant removes the sibling link');
SELECT is(pg_temp.remote_grant('3'), 'not_found', 'the sibling link can no longer grant');
SELECT is(pg_temp.remote_grant('4'), 'consumed', 'replaying the used link still reports consumed');
SELECT is((SELECT count(*) FROM public.consent_records
  WHERE client_id = 'b2000000-0000-4000-8000-000000000002'), 1::bigint,
  'sibling links add no second enrollment');
SELECT is((SELECT count(*) FROM public.consent_tokens
  WHERE token_hash = repeat('5', 64) AND consumed_at IS NULL), 1::bigint,
  'another client''s link is untouched');

UPDATE public.clients SET archived_at = clock_timestamp()
WHERE id = 'b2000000-0000-4000-8000-000000000004';
SELECT is(pg_temp.remote_grant('6'), 'not_found', 'archived client cannot grant by link');
SELECT is(pg_temp.inperson_grant('b2000000-0000-4000-8000-000000000004'), 'not_found',
  'archived client cannot grant in person');
SELECT is((SELECT count(*) FROM public.consent_records
  WHERE client_id = 'b2000000-0000-4000-8000-000000000004'), 0::bigint,
  'archived client gains no consent record');
SELECT is((SELECT consent_recorded_at FROM public.clients
  WHERE id = 'b2000000-0000-4000-8000-000000000004'), NULL::timestamptz,
  'archived client is not stamped');
SELECT is((SELECT count(*) FROM public.consent_tokens
  WHERE token_hash = repeat('6', 64) AND consumed_at IS NULL), 1::bigint,
  'archived client''s link is left unused');

UPDATE public.clients SET archived_at = NULL
WHERE id = 'b2000000-0000-4000-8000-000000000004';
SELECT is(pg_temp.remote_grant('6'), 'ok', 'the link works again after unarchive');
SELECT ok((SELECT bool_and(prosecdef AND proconfig @> ARRAY['search_path=""']::text[])
  FROM pg_proc WHERE oid IN (
    'public.record_remote_consent_governed(text,text,text,text,text,text,text,timestamptz)'::regprocedure,
    'public.record_inperson_consent_governed(uuid,uuid,text,text,text,timestamptz,text,text,text,text,text,timestamptz)'::regprocedure
  )), 'replaced RPCs stay SECURITY DEFINER with an empty search path');
SELECT ok(NOT has_function_privilege('authenticated',
    'public.record_inperson_consent_governed(uuid,uuid,text,text,text,timestamptz,text,text,text,text,text,timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('anon',
    'public.record_remote_consent_governed(text,text,text,text,text,text,text,timestamptz)', 'EXECUTE'),
  'browser roles still cannot execute the replaced RPCs');

SELECT * FROM finish();
ROLLBACK;
