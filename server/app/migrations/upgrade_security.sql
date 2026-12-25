-- Apply as schema owner with the API stopped.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path TO folio;
DO $$ BEGIN
  IF (SELECT max(version) FROM schema_versions) IS DISTINCT FROM 4 THEN
    RAISE EXCEPTION 'Expected Folio schema version 4';
  END IF;
END $$;
\ir 005_security.sql
GRANT SELECT, INSERT, UPDATE, DELETE ON session_details TO folio_runtime;
GRANT SELECT, INSERT ON security_events TO folio_runtime;
REVOKE UPDATE, DELETE ON security_events FROM folio_runtime;
INSERT INTO schema_versions(version) VALUES (5);
COMMIT;
