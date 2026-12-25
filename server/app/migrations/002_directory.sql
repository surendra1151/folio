CREATE TABLE IF NOT EXISTS directory_tokens(
    workspace TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    digest TEXT NOT NULL UNIQUE, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS directory_users(
    uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    external_id TEXT, issuer TEXT NOT NULL, subject TEXT, active INTEGER NOT NULL CHECK(active IN (0,1)),
    UNIQUE(workspace,external_id), UNIQUE(issuer,subject));
CREATE TABLE IF NOT EXISTS directory_states(
    state TEXT PRIMARY KEY, browser TEXT NOT NULL, workspace TEXT NOT NULL REFERENCES workspaces(id),
    issuer TEXT NOT NULL, nonce TEXT NOT NULL, verifier TEXT NOT NULL, expires TEXT NOT NULL);
