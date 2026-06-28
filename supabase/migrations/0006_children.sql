-- ============================================================================
-- 0006_children.sql
-- profiles — child profiles (us_create_child_profile).
--
-- Creates public.children (the §M CHILDREN source of truth), its indexes, RLS
-- (mother own-row + operator read, per the canonical templates in 0002), and the
-- private child-photos Storage bucket with path-prefix RLS scoping objects to the
-- owning mother's id.
--
-- Maps to stories/us_create_child_profile/tech.md §Schema Changes.
-- Applied to the live dev DB via a Node `postgres` runner (no supabase CLI here),
-- the same path 0002–0005 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — public.children ----------------------------------------------------
-- mother_id is the §3 ownership spine (FK → public.users, ON DELETE RESTRICT so a
-- mother with children cannot be silently removed). name is non-blank but NOT
-- unique (EDGE-2). date_of_birth is past + plausible (CHECK). Sensitive + care
-- free-text fields are length-capped at 2000 (EDGE-4); over-limit is rejected at
-- the DB boundary too, backing the Zod cap. Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.children (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mother_id     uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  name          text NOT NULL CHECK (length(btrim(name)) >= 1 AND length(name) <= 200),
  date_of_birth date NOT NULL
                  CHECK (date_of_birth <= current_date
                         AND date_of_birth >= (current_date - interval '18 years')),
  allergies     text CHECK (allergies     IS NULL OR length(allergies)     <= 2000),
  medical_notes text CHECK (medical_notes IS NULL OR length(medical_notes) <= 2000),
  special_needs text CHECK (special_needs IS NULL OR length(special_needs) <= 2000),
  preferences   text CHECK (preferences   IS NULL OR length(preferences)   <= 2000),
  photo_url     text CHECK (photo_url      IS NULL OR length(photo_url)      <= 1024),
  archived_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Step 2 — indexes ------------------------------------------------------------
-- Dominant query: list a mother's children (also the tenancy scope).
CREATE INDEX IF NOT EXISTS children_mother_id_idx
  ON public.children (mother_id);
-- Active-children list (used now; consumed by us_edit_child_profile AC-4).
CREATE INDEX IF NOT EXISTS children_mother_active_idx
  ON public.children (mother_id)
  WHERE archived_at IS NULL;

-- Step 3 — RLS on public.children (D-3 backstop) ------------------------------
-- The application guard derives mother_id from the session; RLS is the data
-- boundary so a forgotten app-layer scope still cannot leak. Policies are the
-- canonical templates from 0002. The service role bypasses RLS (server-side
-- inserts run as service role; the operator-on-behalf path is us_reception_manage_child).
ALTER TABLE public.children ENABLE ROW LEVEL SECURITY;

-- mother: own rows only (AC-1/AC-3) — read AND write.
DROP POLICY IF EXISTS "children mother own" ON public.children;
CREATE POLICY "children mother own"
  ON public.children
  FOR ALL
  USING      (mother_id = auth.uid())
  WITH CHECK (mother_id = auth.uid());

-- reception_admin/admin: operator read across mothers per §4/§7 duties (AC-3).
DROP POLICY IF EXISTS "children operator read" ON public.children;
CREATE POLICY "children operator read"
  ON public.children
  FOR SELECT
  USING (public.app_role() IN ('reception_admin', 'admin'));

-- nanuna in_care care scope (AC-2 / EDGE-3) is attached by the childcare story
-- when public.custody_records exists (template recorded in 0002); not added here.

-- Step 4 — private child-photos Storage bucket + path-prefix RLS --------------
-- Private bucket: photos are sensitive child data, never on a public/guessable
-- URL (D-1, NFR-2). Reads go through short-lived signed URLs. Objects are scoped
-- to the owning mother by the FIRST path segment = her auth.uid() (e.g.
-- "<mother_id>/<child>/<file>"). Reversible: drop policies + delete bucket.
INSERT INTO storage.buckets (id, name, public)
VALUES ('child-photos', 'child-photos', false)
ON CONFLICT (id) DO NOTHING;

-- A user may read/write ONLY objects whose first path segment is their own id.
DROP POLICY IF EXISTS "child-photos owner read"   ON storage.objects;
DROP POLICY IF EXISTS "child-photos owner insert" ON storage.objects;
DROP POLICY IF EXISTS "child-photos owner update" ON storage.objects;
DROP POLICY IF EXISTS "child-photos owner delete" ON storage.objects;

CREATE POLICY "child-photos owner read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'child-photos'
         AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "child-photos owner insert"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'child-photos'
              AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "child-photos owner update"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'child-photos'
         AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "child-photos owner delete"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'child-photos'
         AND (storage.foldername(name))[1] = auth.uid()::text);

-- Step 5 — (no migration) public.audit_log + public.users exist (0001 / DEP-1).
-- This story writes child.created rows via the shared audit utility.
-- ============================================================================
