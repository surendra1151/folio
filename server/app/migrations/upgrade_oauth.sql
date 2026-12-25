-- Run with psql as the schema owner on a version 3 database.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path TO folio;
DO $$ BEGIN
  IF (SELECT max(version) FROM schema_versions) IS DISTINCT FROM 3 THEN
    RAISE EXCEPTION 'Expected Folio schema version 3';
  END IF;
END $$;
\ir 004_oauth.sql
GRANT SELECT, INSERT, UPDATE, DELETE ON oauth_clients, oauth_requests, oauth_grants TO folio_runtime;
INSERT INTO schema_versions(version) VALUES (4);
COMMIT;
