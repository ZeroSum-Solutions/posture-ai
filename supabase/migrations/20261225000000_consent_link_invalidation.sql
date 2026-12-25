-- Governed consent writers: a grant removes the client's unused consent links,
-- and archived clients cannot gain consent records. Withdrawal is unchanged and
-- still works on archived clients. CREATE OR REPLACE keeps the existing grants.

CREATE OR REPLACE FUNCTION public.record_inperson_consent_governed(
  p_client_id uuid,
  p_practitioner_id uuid,
  p_document_id text,
  p_document_version text,
  p_document_body_sha256 text,
  p_document_effective_at timestamptz,
  p_jurisdiction text,
  p_product_scope text,
  p_signer_name text,
  p_signer_relationship text,
  p_consent_hash text,
  p_signed_at timestamptz
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_client_id IS NULL
    OR p_practitioner_id IS NULL
    OR p_document_id IS NULL
    OR p_document_version IS NULL
    OR p_document_body_sha256 IS NULL
    OR p_document_effective_at IS NULL
    OR p_jurisdiction IS NULL
    OR p_product_scope IS NULL
    OR p_signer_name IS NULL
    OR p_signer_relationship IS NULL
    OR p_consent_hash IS NULL
    OR p_signed_at IS NULL
    OR pg_catalog.char_length(pg_catalog.btrim(p_document_id)) NOT BETWEEN 1 AND 128
    OR pg_catalog.char_length(pg_catalog.btrim(p_document_version)) NOT BETWEEN 1 AND 128
    OR p_document_body_sha256 !~ '^[0-9a-f]{64}$'
    OR pg_catalog.char_length(pg_catalog.btrim(p_jurisdiction)) NOT BETWEEN 1 AND 32
    OR pg_catalog.char_length(pg_catalog.btrim(p_product_scope)) NOT BETWEEN 1 AND 128
    OR pg_catalog.char_length(pg_catalog.btrim(p_signer_name)) NOT BETWEEN 1 AND 200
    OR p_signer_relationship NOT IN ('self', 'parent', 'legal_guardian', 'other')
    OR p_consent_hash !~ '^[0-9a-f]{64}$'
    OR p_document_effective_at > p_signed_at
    OR p_signed_at > pg_catalog.clock_timestamp() + interval '5 minutes'
  THEN
    RETURN 'invalid_input';
  END IF;

  -- Match the repository's lock order: active practitioner before owned client.
  PERFORM 1
    FROM public.practitioners p
    WHERE p.id = p_practitioner_id
      AND p.access_status = 'active'
      AND p.role = 'practitioner'
    FOR SHARE;
  IF NOT FOUND THEN RETURN 'practitioner_unavailable'; END IF;

  PERFORM 1
    FROM public.clients c
    WHERE c.id = p_client_id
      AND c.practitioner_id = p_practitioner_id
      AND c.deleted_at IS NULL
      AND c.archived_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  INSERT INTO public.consent_records (
    client_id,
    practitioner_id,
    kind,
    consent_version,
    consent_hash,
    signer_name,
    signer_relationship,
    method,
    jurisdiction,
    signed_at,
    legal_document_id,
    legal_document_version,
    legal_document_body_sha256,
    legal_document_effective_at,
    legal_jurisdiction,
    legal_product_scope,
    legal_provenance_state
  ) VALUES (
    p_client_id,
    p_practitioner_id,
    'enrollment',
    pg_catalog.btrim(p_document_version),
    p_consent_hash,
    pg_catalog.btrim(p_signer_name),
    p_signer_relationship::public.signer_relationship_enum,
    'e_signature',
    pg_catalog.btrim(p_jurisdiction),
    p_signed_at,
    pg_catalog.btrim(p_document_id),
    pg_catalog.btrim(p_document_version),
    p_document_body_sha256,
    p_document_effective_at,
    pg_catalog.btrim(p_jurisdiction),
    pg_catalog.btrim(p_product_scope),
    'governed'
  );

  UPDATE public.clients
    SET consent_recorded_at = p_signed_at
    WHERE id = p_client_id;

  -- Links minted before this grant must not record a second one. Used rows stay
  -- so a replay still answers 'consumed' and retention removes them.
  DELETE FROM public.consent_tokens ct
  WHERE ct.client_id = p_client_id
    AND ct.practitioner_id = p_practitioner_id
    AND ct.consumed_at IS NULL;

  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION public.record_remote_consent_governed(
  p_token_hash text,
  p_presented_document_id text,
  p_presented_document_version text,
  p_presented_document_body_sha256 text,
  p_signer_name text,
  p_signer_relationship text,
  p_consent_hash text,
  p_signed_at timestamptz
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_client_id uuid;
  v_practitioner_id uuid;
  v_document_id text;
  v_document_version text;
  v_document_body_sha256 text;
  v_document_effective_at timestamptz;
  v_jurisdiction text;
  v_product_scope text;
  v_provenance_state text;
  v_recorded_at timestamptz := pg_catalog.clock_timestamp();
BEGIN
  IF p_token_hash IS NULL
    OR p_presented_document_id IS NULL
    OR p_presented_document_version IS NULL
    OR p_presented_document_body_sha256 IS NULL
    OR p_signer_name IS NULL
    OR p_signer_relationship IS NULL
    OR p_consent_hash IS NULL
    OR p_token_hash !~ '^[0-9a-f]{64}$'
    OR p_signed_at IS NULL
    OR pg_catalog.char_length(pg_catalog.btrim(p_presented_document_id)) NOT BETWEEN 1 AND 128
    OR pg_catalog.char_length(pg_catalog.btrim(p_presented_document_version)) NOT BETWEEN 1 AND 128
    OR p_presented_document_body_sha256 !~ '^[0-9a-f]{64}$'
    OR pg_catalog.char_length(pg_catalog.btrim(p_signer_name)) NOT BETWEEN 1 AND 200
    OR p_signer_relationship NOT IN ('self', 'parent', 'legal_guardian', 'other')
    OR p_consent_hash !~ '^[0-9a-f]{64}$'
    OR p_signed_at > v_recorded_at + interval '5 minutes'
  THEN
    RETURN 'invalid_input';
  END IF;

  SELECT
    ct.client_id,
    ct.practitioner_id,
    ct.legal_document_id,
    ct.legal_document_version,
    ct.legal_document_body_sha256,
    ct.legal_document_effective_at,
    ct.legal_jurisdiction,
    ct.legal_product_scope,
    ct.legal_provenance_state
  INTO
    v_client_id,
    v_practitioner_id,
    v_document_id,
    v_document_version,
    v_document_body_sha256,
    v_document_effective_at,
    v_jurisdiction,
    v_product_scope,
    v_provenance_state
  FROM public.consent_tokens ct
  WHERE ct.token_hash = p_token_hash;

  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_provenance_state <> 'governed'
    OR v_document_id IS NULL
    OR v_document_version IS NULL
    OR v_document_body_sha256 IS NULL
    OR v_document_effective_at IS NULL
    OR v_jurisdiction IS NULL
    OR v_product_scope IS NULL
  THEN
    RETURN 'ungoverned';
  END IF;

  IF pg_catalog.btrim(p_presented_document_id) <> v_document_id
    OR pg_catalog.btrim(p_presented_document_version) <> v_document_version
    OR p_presented_document_body_sha256 <> v_document_body_sha256
  THEN
    RETURN 'document_mismatch';
  END IF;

  IF v_document_effective_at > p_signed_at THEN
    RETURN 'not_effective';
  END IF;

  -- Match practitioner/client lock ordering used by admission and erasure paths.
  PERFORM 1
    FROM public.practitioners p
    WHERE p.id = v_practitioner_id
      AND p.access_status = 'active'
      AND p.role = 'practitioner'
    FOR SHARE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  PERFORM 1
    FROM public.clients c
    WHERE c.id = v_client_id
      AND c.practitioner_id = v_practitioner_id
      AND c.deleted_at IS NULL
      AND c.archived_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  -- Expiry is checked against database time, not caller-provided signed_at, so a
  -- backdated request cannot revive an expired link.
  UPDATE public.consent_tokens
    SET consumed_at = v_recorded_at
    WHERE token_hash = p_token_hash
      AND consumed_at IS NULL
      AND expires_at > v_recorded_at;

  IF NOT FOUND THEN
    IF EXISTS (
      SELECT 1
      FROM public.consent_tokens ct
      WHERE ct.token_hash = p_token_hash
        AND ct.consumed_at IS NOT NULL
    ) THEN
      RETURN 'consumed';
    END IF;
    RETURN 'expired';
  END IF;

  INSERT INTO public.consent_records (
    client_id,
    practitioner_id,
    kind,
    consent_version,
    consent_hash,
    signer_name,
    signer_relationship,
    method,
    jurisdiction,
    signed_at,
    recorded_at,
    legal_document_id,
    legal_document_version,
    legal_document_body_sha256,
    legal_document_effective_at,
    legal_jurisdiction,
    legal_product_scope,
    legal_provenance_state
  ) VALUES (
    v_client_id,
    v_practitioner_id,
    'enrollment',
    v_document_version,
    p_consent_hash,
    pg_catalog.btrim(p_signer_name),
    p_signer_relationship::public.signer_relationship_enum,
    'remote_link',
    v_jurisdiction,
    p_signed_at,
    v_recorded_at,
    v_document_id,
    v_document_version,
    v_document_body_sha256,
    v_document_effective_at,
    v_jurisdiction,
    v_product_scope,
    'governed'
  );

  UPDATE public.clients
    SET consent_recorded_at = p_signed_at
    WHERE id = v_client_id;

  -- One grant closes the client's other links. The claimed row is already
  -- consumed, so it survives and a replay still answers 'consumed'.
  DELETE FROM public.consent_tokens ct
  WHERE ct.client_id = v_client_id
    AND ct.practitioner_id = v_practitioner_id
    AND ct.consumed_at IS NULL;

  RETURN 'ok';
END;
$$;
