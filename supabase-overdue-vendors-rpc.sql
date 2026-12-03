-- ====================================================================
-- Overdue Vendors Report (ვადაგადაცილებული მომწოდებლები) - Fast SQL RPC
-- ====================================================================
-- Moves overdue calculation to PostgreSQL so the client receives ONLY
-- overdue vendor rows (~15-20 KB in 1 request) instead of fetching all
-- vendors + all completed orders (100+ KB, capped at 1,000 rows).
-- Safe to re-run (idempotent).

-- Ensure optimal partial index for O(1) latest completed order lookup per vendor
CREATE INDEX IF NOT EXISTS idx_orders_vendor_completed_date_desc
  ON public.orders (vendor_id, order_date DESC)
  WHERE is_deleted = false AND status = 'completed';

CREATE OR REPLACE FUNCTION public.get_overdue_vendors()
RETURNS TABLE (
  id TEXT,
  id_code TEXT,
  company_name TEXT,
  trade_name TEXT,
  city TEXT,
  district TEXT,
  manager_id UUID,
  status TEXT,
  final_delivery_date DATE,
  days_ago INT,
  overdue_days INT,
  threshold INT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH today_ctx AS (
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tbilisi')::date AS today_date
  ),
  vendor_base AS (
    SELECT
      v.id,
      COALESCE(NULLIF(v.id_code, ''), 'N/A') AS id_code,
      COALESCE(v.company_name, '') AS company_name,
      COALESCE(v.trade_name, '') AS trade_name,
      v.city,
      v.district,
      v.manager_id,
      COALESCE(NULLIF(v.status, ''), 'Active') AS status,
      v.overdue_threshold_days,
      v.created_at,
      CASE
        WHEN lo.order_date IS NOT NULL AND v.last_order_date IS NOT NULL
          THEN GREATEST(lo.order_date, v.last_order_date)
        ELSE COALESCE(lo.order_date, v.last_order_date)
      END AS last_delivery_ts
    FROM public.vendors v
    LEFT JOIN LATERAL (
      SELECT o.order_date
      FROM public.orders o
      WHERE o.vendor_id = v.id
        AND o.is_deleted = false
        AND o.status = 'completed'
        AND o.order_date IS NOT NULL
      ORDER BY o.order_date DESC
      LIMIT 1
    ) lo ON true
    WHERE v.is_deleted = false
      AND COALESCE(v.status, 'Active') NOT IN ('Closed', 'Cancelled')
      AND (
        (v.overdue_threshold_days IS NOT NULL AND v.overdue_threshold_days > 0)
        OR v.last_order_date IS NULL
      )
  ),
  evaluated AS (
    SELECT
      vb.id,
      vb.id_code,
      vb.company_name,
      vb.trade_name,
      vb.city,
      vb.district,
      vb.manager_id,
      vb.status,
      CASE
        WHEN vb.last_delivery_ts IS NOT NULL
          THEN (vb.last_delivery_ts AT TIME ZONE 'Asia/Tbilisi')::date
        ELSE NULL
      END AS final_delivery_date,
      CASE
        WHEN vb.last_delivery_ts IS NOT NULL THEN
          GREATEST(0, (tc.today_date - (vb.last_delivery_ts AT TIME ZONE 'Asia/Tbilisi')::date))::INT
        ELSE
          GREATEST(0, (tc.today_date - (COALESCE(vb.created_at, CURRENT_TIMESTAMP) AT TIME ZONE 'Asia/Tbilisi')::date))::INT
      END AS days_ago,
      CASE
        WHEN vb.last_delivery_ts IS NOT NULL THEN vb.overdue_threshold_days::INT
        ELSE 30
      END AS threshold
    FROM vendor_base vb
    CROSS JOIN today_ctx tc
    WHERE
      (vb.last_delivery_ts IS NOT NULL AND vb.overdue_threshold_days IS NOT NULL AND vb.overdue_threshold_days > 0)
      OR vb.last_delivery_ts IS NULL
  )
  SELECT
    e.id,
    e.id_code,
    e.company_name,
    e.trade_name,
    e.city,
    e.district,
    e.manager_id,
    e.status,
    e.final_delivery_date,
    e.days_ago,
    (e.days_ago - e.threshold)::INT AS overdue_days,
    e.threshold
  FROM evaluated e
  WHERE (e.days_ago - e.threshold) > 0
  ORDER BY overdue_days DESC, e.trade_name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_overdue_vendors() TO authenticated;
