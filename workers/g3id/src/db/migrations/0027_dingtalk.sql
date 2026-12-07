-- DingTalk Enterprise Internal App alongside Slack and Discord (one chat provider per team).
-- D1 ignores `PRAGMA foreign_keys = OFF` in migrations, so checks are deferred to the end.
PRAGMA defer_foreign_keys = true;

CREATE TABLE dingtalk_installations (
  team_id TEXT PRIMARY KEY NOT NULL REFERENCES teams(id),
  corp_id TEXT NOT NULL UNIQUE,
  org_name TEXT,
  installed_by TEXT REFERENCES core_users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE dingtalk_webhooks (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id),
  name TEXT NOT NULL,
  webhook_url_encrypted TEXT NOT NULL,
  signing_secret_encrypted TEXT NOT NULL,
  created_by TEXT REFERENCES core_users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX dingtalk_webhooks_team_id_idx ON dingtalk_webhooks(team_id);

-- 'dingtalk' becomes a sign-in provider and caches each member's org staff userid for batchSend DMs.
CREATE TABLE core_user_identities_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES core_users(id),
  provider TEXT NOT NULL CHECK (provider IN ('local', 'google', 'slack', 'discord', 'dingtalk', 'github', 'steam')),
  provider_id TEXT,
  provider_email TEXT,
  provider_org_user_id TEXT,
  password_hash TEXT,
  access_token TEXT,
  refresh_token TEXT,
  token_expires_at INTEGER,
  token_scopes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (provider, provider_id)
);

INSERT INTO core_user_identities_new (
  id, user_id, provider, provider_id, provider_email, password_hash, access_token,
  refresh_token, token_expires_at, token_scopes, created_at, updated_at
)
SELECT
  id, user_id, provider, provider_id, provider_email, password_hash, access_token,
  refresh_token, token_expires_at, token_scopes, created_at, updated_at
FROM core_user_identities;

DROP TABLE core_user_identities;
ALTER TABLE core_user_identities_new RENAME TO core_user_identities;
CREATE INDEX core_user_identities_user_id_idx ON core_user_identities(user_id);
