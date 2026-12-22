-- Tables marked "chain" are rebuilt from events and can be emptied at any time.
-- Times are unix seconds in ledger time unless the column is a timestamptz.

CREATE TABLE cursors (            -- chain
  contract_id text PRIMARY KEY,
  cursor text,
  ledger bigint NOT NULL DEFAULT 0,
  ledger_time bigint NOT NULL DEFAULT 0
);

CREATE TABLE events (             -- chain
  id text PRIMARY KEY,
  type text NOT NULL,
  sub_id bigint,
  ledger bigint NOT NULL,
  closed_at bigint NOT NULL,
  tx_hash text NOT NULL
);

CREATE TABLE plans (              -- chain
  id bigint PRIMARY KEY,
  merchant text NOT NULL,
  token text NOT NULL,
  amount numeric(39,0) NOT NULL,
  period_secs bigint NOT NULL,
  trial_secs bigint NOT NULL,
  grace_secs bigint NOT NULL,
  active boolean NOT NULL,
  created_at bigint NOT NULL
);
CREATE INDEX ON plans (merchant);

-- Names live off chain. Keyed by contract too, so a redeploy cannot mix them up.
CREATE TABLE plan_details (
  contract_id text NOT NULL,
  plan_id bigint NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  merchant_name text NOT NULL DEFAULT '',
  PRIMARY KEY (contract_id, plan_id)
);

CREATE TABLE subscriptions (      -- chain
  id bigint PRIMARY KEY,
  plan_id bigint NOT NULL,
  subscriber text NOT NULL,
  merchant text NOT NULL,
  token text NOT NULL,
  amount numeric(39,0) NOT NULL,
  period_secs bigint NOT NULL,
  grace_secs bigint NOT NULL,
  status text NOT NULL,
  budget_remaining numeric(39,0) NOT NULL,
  next_charge_at bigint NOT NULL,
  past_due_since bigint NOT NULL DEFAULT 0,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  charges int NOT NULL DEFAULT 0,
  total_charged numeric(39,0) NOT NULL DEFAULT 0,
  total_refunded numeric(39,0) NOT NULL DEFAULT 0,
  live_until bigint NOT NULL DEFAULT 0,
  last_failure text,
  cancel_reason text,
  created_at bigint NOT NULL,
  cancelled_at bigint,
  -- Keeper bookkeeping, not part of the chain state.
  attempts int NOT NULL DEFAULT 0,
  retry_at bigint NOT NULL DEFAULT 0
);
CREATE INDEX ON subscriptions (merchant, status);
CREATE INDEX ON subscriptions (subscriber);
CREATE INDEX ON subscriptions (next_charge_at) WHERE status <> 'cancelled';

CREATE TABLE charges (            -- chain
  id text PRIMARY KEY,
  sub_id bigint NOT NULL,
  plan_id bigint NOT NULL,
  merchant text NOT NULL,
  subscriber text NOT NULL,
  token text NOT NULL,
  amount numeric(39,0) NOT NULL,
  status text NOT NULL,
  reason text,
  tx_hash text NOT NULL,
  created_at bigint NOT NULL
);
CREATE INDEX ON charges (merchant, created_at);
CREATE INDEX ON charges (sub_id);

CREATE TABLE refunds (            -- chain
  id text PRIMARY KEY,
  sub_id bigint NOT NULL,
  plan_id bigint NOT NULL,
  merchant text NOT NULL,
  subscriber text NOT NULL,
  token text NOT NULL,
  amount numeric(39,0) NOT NULL,
  tx_hash text NOT NULL,
  created_at bigint NOT NULL
);
CREATE INDEX ON refunds (merchant, created_at);
CREATE INDEX ON refunds (sub_id);

CREATE TABLE webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant text NOT NULL,
  url text NOT NULL,
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON webhook_endpoints (merchant);

CREATE TABLE webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id uuid NOT NULL REFERENCES webhook_endpoints (id) ON DELETE CASCADE,
  event_id text NOT NULL,
  type text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  response_status int,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  UNIQUE (endpoint_id, event_id)
);
CREATE INDEX ON webhook_deliveries (next_attempt_at) WHERE status = 'pending';

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  address text NOT NULL,
  challenge_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
