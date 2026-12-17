-- KnowYourDoc: initial schema

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE users (
  id              SERIAL PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL DEFAULT '',
  role            TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('admin', 'editor', 'reader')),
  password_hash   TEXT,
  totp_secret     TEXT,
  totp_enabled    BOOLEAN NOT NULL DEFAULT FALSE,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  failed_logins   INTEGER NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  invite_hash     TEXT,
  invite_expires  TIMESTAMPTZ,
  last_login      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- MFA backup codes: 10 per user, stored only as SHA-256, each usable once
CREATE TABLE backup_codes (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  used_at    TIMESTAMPTZ
);
CREATE INDEX idx_backup_codes_user ON backup_codes(user_id);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,          -- SHA-256 of the cookie value
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pending_2fa BOOLEAN NOT NULL DEFAULT FALSE,
  ip          TEXT,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE api_tokens (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,      -- SHA-256 of the token
  prefix      TEXT NOT NULL,             -- first characters, to recognise the token in the list
  can_write   BOOLEAN NOT NULL DEFAULT FALSE,
  last_used   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE topics (
  id          SERIAL PRIMARY KEY,
  parent_id   INTEGER REFERENCES topics(id) ON DELETE RESTRICT,
  name        TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT 'folder',
  description TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_topics_parent ON topics(parent_id);

CREATE TABLE entries (
  id          SERIAL PRIMARY KEY,
  topic_id    INTEGER NOT NULL REFERENCES topics(id) ON DELETE RESTRICT,
  title       TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'Notiz',
  body        TEXT NOT NULL DEFAULT '',
  tags        JSONB NOT NULL DEFAULT '[]',
  meta        JSONB NOT NULL DEFAULT '{}',
  pinned      BOOLEAN NOT NULL DEFAULT FALSE,
  pii         INTEGER NOT NULL DEFAULT 0,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  search      TSVECTOR
);
CREATE INDEX idx_entries_topic ON entries(topic_id);
CREATE INDEX idx_entries_updated ON entries(updated_at DESC);
CREATE INDEX idx_entries_search ON entries USING GIN(search);
CREATE INDEX idx_entries_tags ON entries USING GIN(tags);

-- Full-text index: title (A), tags (B), body (C). 'simple' works for every language and keeps technical terms intact.
CREATE FUNCTION entries_search_update() RETURNS trigger AS $$
BEGIN
  NEW.search :=
    setweight(to_tsvector('simple', coalesce(NEW.title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce((SELECT string_agg(value, ' ') FROM jsonb_array_elements_text(NEW.tags)), '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(NEW.body, '')), 'C');
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER entries_search_trg BEFORE INSERT OR UPDATE OF title, body, tags ON entries
  FOR EACH ROW EXECUTE FUNCTION entries_search_update();

CREATE TABLE versions (
  id         SERIAL PRIMARY KEY,
  entry_id   INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  title      TEXT,
  body       TEXT,
  tags       JSONB,
  meta       JSONB,
  saved_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  saved_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_versions_entry ON versions(entry_id);

CREATE TABLE audit_log (
  id         BIGSERIAL PRIMARY KEY,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_email TEXT,
  action     TEXT NOT NULL,
  target     TEXT,
  detail     JSONB,
  ip         TEXT
);
CREATE INDEX idx_audit_at ON audit_log(at DESC);

-- Images pasted or uploaded in the editor. Stored in the database so one backup (pg_dump) holds everything.
CREATE TABLE uploads (
  id          TEXT PRIMARY KEY,           -- random, unguessable id used in the URL
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  data        BYTEA NOT NULL,
  filename    TEXT NOT NULL DEFAULT '',
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
