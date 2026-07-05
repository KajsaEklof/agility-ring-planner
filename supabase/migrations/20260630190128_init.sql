-- Reusable trigger function for auto-updating updated_at on any table
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- show_plans: one row per saved ring plan
CREATE TABLE show_plans (
  id               uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  show_name        text NOT NULL,
  agility_plaza_id text,
  plan_data        jsonb NOT NULL,
  created_at       timestamptz DEFAULT now() NOT NULL,
  updated_at       timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX show_plans_user_id_idx ON show_plans(user_id);

CREATE TRIGGER set_show_plans_updated_at
  BEFORE UPDATE ON show_plans
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- plan_shares: who a plan has been shared with
CREATE TABLE plan_shares (
  id                  uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  plan_id             uuid NOT NULL REFERENCES show_plans(id) ON DELETE CASCADE,
  shared_with_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  shared_with_email   text,
  can_edit            boolean NOT NULL DEFAULT false,
  created_at          timestamptz DEFAULT now() NOT NULL,
  -- every share row must have at least one recipient identifier
  CONSTRAINT has_recipient CHECK (
    shared_with_user_id IS NOT NULL OR shared_with_email IS NOT NULL
  ),
  UNIQUE (plan_id, shared_with_user_id)
);

-- Prevent sharing the same plan twice to the same unregistered email
CREATE UNIQUE INDEX plan_shares_plan_email_idx
  ON plan_shares(plan_id, shared_with_email)
  WHERE shared_with_email IS NOT NULL;

-- Used by RLS and by the email-matching trigger below
CREATE INDEX plan_shares_email_idx ON plan_shares(shared_with_email);

-- SECURITY DEFINER so it runs as the function owner (bypassing RLS on show_plans),
-- which prevents the plan_shares owner policy from recursively re-evaluating show_plans policies.
CREATE OR REPLACE FUNCTION current_user_owns_plan(p_plan_id uuid)
RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM show_plans WHERE id = p_plan_id AND user_id = auth.uid()
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public;

-- PostgREST requires explicit table-level grants for the roles it switches into.
-- RLS policies are checked on top of these grants.
-- Anonymous sign-ins use the `authenticated` role (not `anon`), so no anon grants needed.
GRANT SELECT, INSERT, UPDATE, DELETE ON show_plans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON plan_shares TO authenticated;

-- When a new user signs up, link any pending share invites sent to their email.
-- SECURITY DEFINER so the function runs as its owner (superuser) and can
-- write to plan_shares regardless of the calling user's privileges.
CREATE OR REPLACE FUNCTION match_pending_shares()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE public.plan_shares
     SET shared_with_user_id = NEW.id
   WHERE shared_with_email = NEW.email
     AND shared_with_user_id IS NULL;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION match_pending_shares();
