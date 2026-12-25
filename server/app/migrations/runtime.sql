-- Apply as schema owner after creating a separate, non-owner folio_runtime role.
GRANT USAGE ON SCHEMA folio TO folio_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA folio TO folio_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA folio TO folio_runtime;
REVOKE UPDATE, DELETE ON folio.workspace_audit FROM folio_runtime;
REVOKE INSERT, UPDATE, DELETE ON folio.schema_versions FROM folio_runtime;
REVOKE UPDATE, DELETE ON folio.security_events FROM folio_runtime;
