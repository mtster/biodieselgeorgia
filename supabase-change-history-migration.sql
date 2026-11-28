-- ============================================================================
-- Biodiesel Georgia — Change History Structured Schema Migration
-- Run this in Supabase SQL Editor. Idempotent (safe to re-run).
-- Note: Uses actor_id FK -> profiles(id) (no stale actor name snapshots)
-- and stores entity_id / FK references resolved live against current records.
-- No pg_cron jobs are created.
-- ============================================================================

-- 1. Allow employee_name to be NULL so new rows never store stale name snapshots
ALTER TABLE public.change_history
  ALTER COLUMN employee_name DROP NOT NULL;

-- 2. Add structured audit columns
ALTER TABLE public.change_history
  ADD COLUMN IF NOT EXISTS actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS entity_type TEXT,
  ADD COLUMN IF NOT EXISTS entity_id TEXT,
  ADD COLUMN IF NOT EXISTS action TEXT,
  ADD COLUMN IF NOT EXISTS changes JSONB,
  ADD COLUMN IF NOT EXISTS metadata JSONB,
  ADD COLUMN IF NOT EXISTS summary TEXT,
  ADD COLUMN IF NOT EXISTS is_reverted BOOLEAN DEFAULT false;

-- 3. Best-effort backfill of actor_id for existing legacy rows where employee_name matches a current profile
UPDATE public.change_history ch
SET actor_id = p.id
FROM public.profiles p
WHERE ch.actor_id IS NULL
  AND ch.employee_name IS NOT NULL
  AND LOWER(TRIM(ch.employee_name)) = LOWER(TRIM(p.name));

-- 4. Lightweight B-tree indexes for fast period + filter pagination without heavy scans
CREATE INDEX IF NOT EXISTS idx_change_history_date_desc
  ON public.change_history (date_time DESC);

CREATE INDEX IF NOT EXISTS idx_change_history_actor_date
  ON public.change_history (actor_id, date_time DESC);

CREATE INDEX IF NOT EXISTS idx_change_history_entity_date
  ON public.change_history (entity_type, date_time DESC);

CREATE INDEX IF NOT EXISTS idx_change_history_action_date
  ON public.change_history (action, date_time DESC);

CREATE INDEX IF NOT EXISTS idx_change_history_entity_lookup
  ON public.change_history (entity_type, entity_id);
