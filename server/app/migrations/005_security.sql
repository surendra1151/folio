CREATE TABLE IF NOT EXISTS session_details(
    digest TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
    public_id TEXT UNIQUE NOT NULL, device TEXT NOT NULL, method TEXT NOT NULL,
    started BIGINT NOT NULL, last_seen BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(user_id);
CREATE TABLE IF NOT EXISTS security_events(
    id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(id),
    occurred TEXT NOT NULL, event TEXT NOT NULL, device TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS security_history ON security_events(uid,occurred DESC,id DESC);
