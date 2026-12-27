
BEGIN;

-- Add fields required by subscription upgrades.
-- This migration must run after the subscription requests table
-- is created and before the upgrade/approval RPC migrations.

ALTER TABLE public.dokkan_subscription_requests
  ADD COLUMN IF NOT EXISTS billing_cycle text
    NOT NULL DEFAULT 'monthly',

  ADD COLUMN IF NOT EXISTS request_type text
    NOT NULL DEFAULT 'subscription',

  ADD COLUMN IF NOT EXISTS current_plan_code text,

  ADD COLUMN IF NOT EXISTS current_subscription_started_at timestamptz,

  ADD COLUMN IF NOT EXISTS current_subscription_ends_at timestamptz,

  ADD COLUMN IF NOT EXISTS current_subscription_paid_amount_egp numeric(12,2),

  ADD COLUMN IF NOT EXISTS target_plan_price_egp numeric(12,2),

  ADD COLUMN IF NOT EXISTS upgrade_credit_egp numeric(12,2),

  ADD COLUMN IF NOT EXISTS amount_due_egp numeric(12,2);

-- Keep historical annual requests readable.
ALTER TABLE public.dokkan_subscription_requests
  ADD CONSTRAINT dokkan_subscription_requests_billing_cycle_check
  CHECK (billing_cycle IN ('monthly', 'annual'));

ALTER TABLE public.dokkan_subscription_requests
  ADD CONSTRAINT dokkan_subscription_requests_request_type_check
  CHECK (request_type IN ('subscription', 'upgrade'));

ALTER TABLE public.dokkan_subscription_requests
  ADD CONSTRAINT dokkan_subscription_requests_upgrade_amounts_check
  CHECK (
    (
      current_subscription_paid_amount_egp IS NULL
      OR current_subscription_paid_amount_egp >= 0
    )
    AND (
      target_plan_price_egp IS NULL
      OR target_plan_price_egp >= 0
    )
    AND (
      upgrade_credit_egp IS NULL
      OR upgrade_credit_egp >= 0
    )
    AND (
      amount_due_egp IS NULL
      OR amount_due_egp >= 0
    )
  );

-- Upgrade requests must contain the full calculation snapshot.
ALTER TABLE public.dokkan_subscription_requests
  ADD CONSTRAINT dokkan_subscription_requests_upgrade_snapshot_check
  CHECK (
    request_type <> 'upgrade'
    OR (
      current_plan_code IS NOT NULL
      AND current_subscription_started_at IS NOT NULL
      AND current_subscription_ends_at IS NOT NULL
      AND current_subscription_paid_amount_egp IS NOT NULL
      AND target_plan_price_egp IS NOT NULL
      AND upgrade_credit_egp IS NOT NULL
      AND amount_due_egp IS NOT NULL
      AND billing_cycle = 'monthly'
    )
  );

CREATE INDEX IF NOT EXISTS
  dokkan_subscription_requests_type_status_idx
ON public.dokkan_subscription_requests (
  request_type,
  status,
  created_at DESC
);

COMMIT;
