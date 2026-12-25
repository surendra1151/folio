CREATE TABLE IF NOT EXISTS oauth_clients(
    id TEXT PRIMARY KEY, label TEXT NOT NULL, redirects TEXT NOT NULL, created BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_requests(
    digest TEXT PRIMARY KEY, params TEXT NOT NULL, expires BIGINT NOT NULL, browser TEXT);
CREATE TABLE IF NOT EXISTS oauth_grants(
    id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    client TEXT REFERENCES oauth_clients(id), label TEXT NOT NULL, scopes TEXT NOT NULL,
    audience TEXT NOT NULL, redirect TEXT, challenge TEXT, code_hash TEXT UNIQUE,
    access_hash TEXT UNIQUE, created BIGINT NOT NULL, expires BIGINT NOT NULL, last_used BIGINT);
CREATE INDEX IF NOT EXISTS oauth_workspace ON oauth_grants(uid,workspace);
