-- Database-level enforcement of the free-tier plan quota and pro-only sharing
-- (ADR 0004). The Go API performs the same checks to return friendly
-- upgrade_required errors; these triggers are the actual boundary, closing the
-- direct-PostgREST bypass (the anon key ships in the frontend bundle, and RLS
-- alone permits authenticated users unlimited inserts on these tables).

-- Plan claim from the caller's JWT: 'beta', 'pro', or '' for the free tier.
-- Lives in app_metadata (server-writable only), never user_metadata.
CREATE OR REPLACE FUNCTION jwt_plan()
RETURNS text AS $$
  SELECT coalesce(auth.jwt() -> 'app_metadata' ->> 'plan', '');
$$ LANGUAGE sql STABLE;

-- True for requests that carry no user JWT (direct SQL, dashboard) or run as
-- the service role — admin operations are never blocked by plan gating.
CREATE OR REPLACE FUNCTION is_admin_request()
RETURNS boolean AS $$
  SELECT auth.jwt() IS NULL OR auth.jwt() ->> 'role' = 'service_role';
$$ LANGUAGE sql STABLE;

-- Free tier: one concurrent saved plan. The count is by owner (NEW.user_id),
-- which RLS already guarantees equals auth.uid() on insert. SECURITY DEFINER
-- so the count sees all of the owner's rows regardless of future RLS changes.
CREATE OR REPLACE FUNCTION enforce_free_plan_quota()
RETURNS TRIGGER AS $$
BEGIN
  IF is_admin_request() OR jwt_plan() IN ('beta', 'pro') THEN
    RETURN NEW;
  END IF;
  IF (SELECT count(*) FROM show_plans WHERE user_id = NEW.user_id) >= 1 THEN
    RAISE EXCEPTION 'upgrade_required: free accounts can save one plan'
      USING HINT = 'Delete your saved plan first, or upgrade for unlimited plans.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE TRIGGER enforce_show_plans_quota
  BEFORE INSERT ON show_plans
  FOR EACH ROW EXECUTE FUNCTION enforce_free_plan_quota();

-- Sharing is a pro/beta feature outright.
CREATE OR REPLACE FUNCTION enforce_pro_sharing()
RETURNS TRIGGER AS $$
BEGIN
  IF is_admin_request() OR jwt_plan() IN ('beta', 'pro') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'upgrade_required: sharing plans requires a pro plan';
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER enforce_plan_shares_pro
  BEFORE INSERT ON plan_shares
  FOR EACH ROW EXECUTE FUNCTION enforce_pro_sharing();
