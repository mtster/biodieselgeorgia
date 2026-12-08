-- ====================================================================
-- City Code Prefix & Fast Next Free Company Code RPC
-- ====================================================================
-- 1. Adds editable lowercase code_prefix column on public.cities
--    (e.g. NULL / '' for Tbilisi -> 1, 2, 3...; 'b-' for Batumi -> b-1, b-2...).
-- 2. Adds a covering partial pattern index on active vendors' lowercased
--    company_code so both prefixed and numeric lookups run as fast index scans.
-- 3. Adds get_next_free_company_code(p_prefix, p_exclude_vendor_id) which
--    computes the lowest available positive integer (filling gaps, including
--    codes freed by soft-deleted vendors where is_deleted = true) directly in
--    PostgreSQL in a single lightweight RPC call.
-- Safe to re-run (idempotent).

ALTER TABLE public.cities
  ADD COLUMN IF NOT EXISTS code_prefix TEXT DEFAULT NULL;

UPDATE public.cities
SET code_prefix = lower(regexp_replace(regexp_replace(btrim(code_prefix), '\s+', '', 'g'), '-+$', ''))
WHERE code_prefix IS NOT NULL
  AND btrim(code_prefix) <> '';

CREATE INDEX IF NOT EXISTS idx_vendors_active_lower_company_code_pattern
  ON public.vendors (lower(btrim(company_code)) text_pattern_ops)
  INCLUDE (id)
  WHERE is_deleted = false;

CREATE OR REPLACE FUNCTION public.get_next_free_company_code(
  p_prefix TEXT DEFAULT '',
  p_exclude_vendor_id TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_raw_prefix TEXT := regexp_replace(regexp_replace(lower(btrim(COALESCE(p_prefix, ''))), '\s+', '', 'g'), '-+$', '');
  v_prefix TEXT := CASE WHEN v_raw_prefix = '' THEN '' ELSE v_raw_prefix || '-' END;
  v_prefix_len INT := length(v_prefix);
  v_like_pattern TEXT;
  v_next_num BIGINT;
BEGIN
  IF v_prefix = '' THEN
    WITH used AS (
      SELECT DISTINCT
        CASE
          WHEN lower(btrim(v.company_code)) ~ '^[0-9]{1,12}$'
            THEN lower(btrim(v.company_code))::BIGINT
          ELSE NULL
        END AS num
      FROM public.vendors v
      WHERE v.is_deleted = false
        AND (p_exclude_vendor_id IS NULL OR p_exclude_vendor_id = '' OR v.id <> p_exclude_vendor_id)
        AND v.company_code IS NOT NULL
        AND lower(btrim(v.company_code)) ~ '^[0-9]{1,12}$'
    ),
    valid_used AS (
      SELECT num FROM used WHERE num IS NOT NULL AND num > 0
    ),
    ordered AS (
      SELECT num, ROW_NUMBER() OVER (ORDER BY num ASC) AS rn
      FROM valid_used
    )
    SELECT COALESCE(
      (SELECT MIN(rn) FROM ordered WHERE num > rn),
      (SELECT COUNT(*) + 1 FROM valid_used)
    )
    INTO v_next_num;

    RETURN v_next_num::TEXT;
  ELSE
    v_like_pattern :=
      replace(replace(replace(v_prefix, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';

    WITH used AS (
      SELECT DISTINCT
        CASE
          WHEN substr(lower(btrim(v.company_code)), v_prefix_len + 1) ~ '^[0-9]{1,12}$'
            THEN substr(lower(btrim(v.company_code)), v_prefix_len + 1)::BIGINT
          ELSE NULL
        END AS num
      FROM public.vendors v
      WHERE v.is_deleted = false
        AND (p_exclude_vendor_id IS NULL OR p_exclude_vendor_id = '' OR v.id <> p_exclude_vendor_id)
        AND v.company_code IS NOT NULL
        AND lower(btrim(v.company_code)) LIKE v_like_pattern ESCAPE E'\\'
        AND substr(lower(btrim(v.company_code)), v_prefix_len + 1) ~ '^[0-9]{1,12}$'
    ),
    valid_used AS (
      SELECT num FROM used WHERE num IS NOT NULL AND num > 0
    ),
    ordered AS (
      SELECT num, ROW_NUMBER() OVER (ORDER BY num ASC) AS rn
      FROM valid_used
    )
    SELECT COALESCE(
      (SELECT MIN(rn) FROM ordered WHERE num > rn),
      (SELECT COUNT(*) + 1 FROM valid_used)
    )
    INTO v_next_num;

    RETURN v_prefix || v_next_num::TEXT;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_next_free_company_code(TEXT, TEXT) TO authenticated;

-- Bulk atomic prefix replacement for a city's vendors (e.g. b-147 -> bt-147)
CREATE OR REPLACE FUNCTION public.replace_city_vendor_code_prefix(
  p_city_id TEXT,
  p_city_name TEXT,
  p_old_prefix TEXT,
  p_new_prefix TEXT
)
RETURNS INT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_old_raw TEXT := regexp_replace(regexp_replace(lower(btrim(COALESCE(p_old_prefix, ''))), '\s+', '', 'g'), '-+$', '');
  v_new_raw TEXT := regexp_replace(regexp_replace(lower(btrim(COALESCE(p_new_prefix, ''))), '\s+', '', 'g'), '-+$', '');
  v_old_prefix TEXT := CASE WHEN v_old_raw = '' THEN '' ELSE v_old_raw || '-' END;
  v_new_prefix TEXT := CASE WHEN v_new_raw = '' THEN '' ELSE v_new_raw || '-' END;
  v_old_len INT := length(v_old_prefix);
  v_like_pattern TEXT;
  v_updated_count INT := 0;
BEGIN
  IF v_old_prefix = '' OR v_old_prefix = v_new_prefix THEN
    RETURN 0;
  END IF;

  v_like_pattern :=
    replace(replace(replace(v_old_prefix, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';

  -- 1. Archive any colliding soft-deleted vendor codes first so unique index on company_code never conflicts
  UPDATE public.vendors d
  SET company_code = 'deleted-' || substr(md5(d.id || clock_timestamp()::text), 1, 8)
  WHERE d.is_deleted = true
    AND lower(btrim(d.company_code)) IN (
      SELECT v_new_prefix || substr(lower(btrim(v.company_code)), v_old_len + 1)
      FROM public.vendors v
      WHERE v.is_deleted = false
        AND v.city IN (COALESCE(p_city_id, ''), COALESCE(p_city_name, ''))
        AND v.company_code IS NOT NULL
        AND lower(btrim(v.company_code)) LIKE v_like_pattern ESCAPE E'\\'
        AND substr(lower(btrim(v.company_code)), v_old_len + 1) ~ '^[0-9]{1,12}$'
    );

  -- 2. Single-statement atomic rewrite of all matching active vendors in this city
  UPDATE public.vendors v
  SET company_code = v_new_prefix || substr(lower(btrim(v.company_code)), v_old_len + 1)
  WHERE v.is_deleted = false
    AND v.city IN (COALESCE(p_city_id, ''), COALESCE(p_city_name, ''))
    AND v.company_code IS NOT NULL
    AND lower(btrim(v.company_code)) LIKE v_like_pattern ESCAPE E'\\'
    AND substr(lower(btrim(v.company_code)), v_old_len + 1) ~ '^[0-9]{1,12}$';

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  RETURN v_updated_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.replace_city_vendor_code_prefix(TEXT, TEXT, TEXT, TEXT) TO authenticated;
