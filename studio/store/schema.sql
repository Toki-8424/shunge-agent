-- One schema and one runtime role per deployed database. Run as schema owner, never the worker.
CREATE SCHEMA IF NOT EXISTS sg_store;
REVOKE ALL ON SCHEMA sg_store FROM PUBLIC;
CREATE TABLE IF NOT EXISTS sg_store.entries (
  tenant text NOT NULL, space text NOT NULL, kind text NOT NULL, id text NOT NULL,
  scope text NOT NULL CHECK(scope IN ('private','project','space','tenant')),
  actor text NOT NULL, chat text NOT NULL, project text NOT NULL,
  rev integer NOT NULL CHECK(rev > 0), payload bytea NOT NULL,
  modified timestamptz NOT NULL DEFAULT now(), created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant,space,kind,id)
);
-- The two authority tables are intentionally not replaced by project imports or data restores.
CREATE TABLE IF NOT EXISTS sg_store.tombstones (
  tenant text NOT NULL, space text NOT NULL, kind text NOT NULL, id text NOT NULL,
  removed timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (tenant,space,kind,id)
);
CREATE TABLE IF NOT EXISTS sg_store.directory (
  tenant text NOT NULL, space text NOT NULL, rev integer NOT NULL CHECK(rev>0), payload bytea NOT NULL,
  PRIMARY KEY (tenant,space)
);
DO $schema$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['entries','tombstones','directory'] LOOP
    EXECUTE format('ALTER TABLE sg_store.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('ALTER TABLE sg_store.%I FORCE ROW LEVEL SECURITY',tab);
    EXECUTE format('DROP POLICY IF EXISTS isolate ON sg_store.%I',tab);
    EXECUTE format('CREATE POLICY isolate ON sg_store.%I USING (tenant = current_setting(''sg.tenant'',true) AND (space = current_setting(''sg.space'',true) OR space = ''@org'')) WITH CHECK (tenant = current_setting(''sg.tenant'',true) AND (space = current_setting(''sg.space'',true) OR space = ''@org''))',tab);
  END LOOP;
END $schema$;
-- PostgreSQL administrator grants to a dedicated LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT role:
-- GRANT USAGE ON SCHEMA sg_store TO sg_runtime;
-- GRANT SELECT,INSERT,UPDATE,DELETE ON sg_store.entries TO sg_runtime;
-- GRANT SELECT,INSERT ON sg_store.tombstones TO sg_runtime;
-- GRANT SELECT,INSERT,UPDATE ON sg_store.directory TO sg_runtime;
