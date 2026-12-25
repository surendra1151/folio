-- Run with psql as the schema owner on a version 2 database.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path TO folio;
DO $$ BEGIN
  IF (SELECT max(version) FROM schema_versions) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Expected Folio schema version 2';
  END IF;
END $$;
\ir 003_mfa.sql
GRANT SELECT, INSERT, UPDATE, DELETE ON mfa_factors, mfa_sessions TO folio_runtime;
INSERT INTO schema_versions(version) VALUES (3);
COMMIT;
