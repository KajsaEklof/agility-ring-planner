-- ---- show_plans ----

ALTER TABLE show_plans ENABLE ROW LEVEL SECURITY;

-- Owners have full access to their own plans
CREATE POLICY "owner full access"
  ON show_plans FOR ALL
  USING (auth.uid() = user_id);

-- Users the plan has been shared with can read it
CREATE POLICY "shared users can select"
  ON show_plans FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM plan_shares
       WHERE plan_id = show_plans.id
         AND shared_with_user_id = auth.uid()
    )
  );

-- Users the plan has been shared with and have edit permission can update it
CREATE POLICY "shared editors can update"
  ON show_plans FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM plan_shares
       WHERE plan_id = show_plans.id
         AND shared_with_user_id = auth.uid()
         AND can_edit = true
    )
  );

-- ---- plan_shares ----

ALTER TABLE plan_shares ENABLE ROW LEVEL SECURITY;

-- Only the plan owner can create, update, or delete share rows.
-- Uses current_user_owns_plan (SECURITY DEFINER) to avoid recursive RLS evaluation
-- between plan_shares and show_plans.
CREATE POLICY "owner manages shares"
  ON plan_shares FOR ALL
  USING (current_user_owns_plan(plan_id));

-- Recipients can see their own share row (so the app knows which plans are shared with them)
CREATE POLICY "recipient can view own share"
  ON plan_shares FOR SELECT
  USING (shared_with_user_id = auth.uid());
