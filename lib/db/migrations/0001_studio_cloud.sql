BEGIN;

CREATE SCHEMA studio_cloud;
REVOKE ALL ON SCHEMA studio_cloud FROM PUBLIC;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'studio_cloud_api') THEN
    CREATE ROLE studio_cloud_api NOLOGIN;
  END IF;
END $$;

CREATE FUNCTION studio_cloud.actor() RETURNS uuid LANGUAGE sql STABLE
SET search_path = pg_catalog AS $$
  SELECT nullif(current_setting('studio_cloud.actor', true), '')::uuid
$$;

CREATE TABLE studio_cloud.projects (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  revision integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cloud_projects_owner ON studio_cloud.projects(owner_id);

CREATE TABLE studio_cloud.documents (
  project_id uuid PRIMARY KEY REFERENCES studio_cloud.projects(id) ON DELETE CASCADE,
  contents jsonb NOT NULL
);

CREATE TABLE studio_cloud.members (
  project_id uuid NOT NULL REFERENCES studio_cloud.projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('editor', 'contributor', 'listener')),
  export_allowed boolean NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX cloud_members_user ON studio_cloud.members(user_id);

CREATE TABLE studio_cloud.invitations (
  digest text PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES studio_cloud.projects(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('editor', 'contributor', 'listener')),
  export_allowed boolean NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours'
);
CREATE INDEX cloud_invitations_project ON studio_cloud.invitations(project_id);

CREATE TABLE studio_cloud.assets (
  project_id uuid NOT NULL REFERENCES studio_cloud.projects(id) ON DELETE CASCADE,
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  media_type text NOT NULL,
  bytes bytea NOT NULL,
  size integer GENERATED ALWAYS AS (octet_length(bytes)) STORED,
  PRIMARY KEY (project_id, digest)
);

CREATE TABLE studio_cloud.revisions (
  project_id uuid NOT NULL REFERENCES studio_cloud.projects(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  operation_id uuid NOT NULL,
  author_id uuid,
  digest text NOT NULL,
  changes jsonb NOT NULL,
  reverted_revision integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, revision),
  UNIQUE (project_id, operation_id)
);

CREATE TABLE studio_cloud.messages (
  project_id uuid NOT NULL REFERENCES studio_cloud.projects(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  author_id uuid,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  track_id text,
  clip_id text,
  beat double precision,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, id)
);
CREATE INDEX cloud_messages_recent ON studio_cloud.messages(project_id, created_at DESC);

CREATE TABLE studio_cloud.presence (
  project_id uuid NOT NULL REFERENCES studio_cloud.projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  track_id text,
  beat double precision,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

CREATE FUNCTION studio_cloud.project_role(workspace uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, studio_cloud AS $$
  SELECT CASE WHEN p.owner_id = studio_cloud.actor() THEN 'owner' ELSE m.role END
  FROM studio_cloud.projects p
  LEFT JOIN studio_cloud.members m ON m.project_id = p.id AND m.user_id = studio_cloud.actor()
  WHERE p.id = workspace
$$;

CREATE FUNCTION studio_cloud.can_copy(workspace uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, studio_cloud AS $$
  SELECT coalesce(p.owner_id = studio_cloud.actor() OR m.export_allowed, false)
  FROM studio_cloud.projects p
  LEFT JOIN studio_cloud.members m ON m.project_id = p.id AND m.user_id = studio_cloud.actor()
  WHERE p.id = workspace
$$;

CREATE FUNCTION studio_cloud.active_member(workspace uuid, member uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, studio_cloud AS $$
  SELECT studio_cloud.project_role(workspace) IS NOT NULL AND EXISTS (
    SELECT 1 FROM studio_cloud.members WHERE project_id = workspace AND user_id = member
  )
$$;

-- The API sets the transaction-local actor and verified email from the identity provider.
-- Redemption is atomic, email-bound and never replaces the recipient's existing role.
CREATE FUNCTION studio_cloud.accept_invite(invite_digest text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, studio_cloud AS $$
DECLARE invite studio_cloud.invitations%ROWTYPE;
BEGIN
  IF studio_cloud.actor() IS NULL THEN RETURN NULL; END IF;
  DELETE FROM studio_cloud.invitations
  WHERE digest = invite_digest AND expires_at > now()
    AND email = current_setting('studio_cloud.email', true)
  RETURNING * INTO invite;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO studio_cloud.members(project_id, user_id, role, export_allowed)
  VALUES (invite.project_id, studio_cloud.actor(), invite.role, invite.export_allowed)
  ON CONFLICT DO NOTHING;
  RETURN invite.project_id;
END $$;

-- Atomically remove data owned by the caller and redact their identity and text in shared history.
CREATE FUNCTION studio_cloud.erase_account() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, studio_cloud AS $$
BEGIN
  DELETE FROM studio_cloud.projects WHERE owner_id = studio_cloud.actor();
  DELETE FROM studio_cloud.members WHERE user_id = studio_cloud.actor();
  DELETE FROM studio_cloud.invitations WHERE email = current_setting('studio_cloud.email', true);
  DELETE FROM studio_cloud.presence WHERE user_id = studio_cloud.actor();
  DELETE FROM studio_cloud.messages WHERE author_id = studio_cloud.actor();
  UPDATE studio_cloud.revisions SET author_id = NULL WHERE author_id = studio_cloud.actor();
END $$;

ALTER TABLE studio_cloud.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_cloud.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_cloud.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_cloud.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_cloud.revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_cloud.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_cloud.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_cloud.presence ENABLE ROW LEVEL SECURITY;

CREATE POLICY project_read ON studio_cloud.projects FOR SELECT
  USING (owner_id = studio_cloud.actor() OR studio_cloud.project_role(id) IS NOT NULL);
CREATE POLICY project_create ON studio_cloud.projects FOR INSERT WITH CHECK (owner_id = studio_cloud.actor());
CREATE POLICY project_change ON studio_cloud.projects FOR UPDATE
  USING (studio_cloud.project_role(id) IN ('owner', 'editor'));
CREATE POLICY project_delete ON studio_cloud.projects FOR DELETE USING (owner_id = studio_cloud.actor());

CREATE POLICY document_read ON studio_cloud.documents FOR SELECT USING (studio_cloud.can_copy(project_id));
CREATE POLICY document_insert ON studio_cloud.documents FOR INSERT WITH CHECK (
  studio_cloud.can_copy(project_id) AND studio_cloud.project_role(project_id) IN ('owner', 'editor'));
CREATE POLICY document_update ON studio_cloud.documents FOR UPDATE USING (
  studio_cloud.can_copy(project_id) AND studio_cloud.project_role(project_id) IN ('owner', 'editor'));

CREATE POLICY member_read ON studio_cloud.members FOR SELECT
  USING (user_id = studio_cloud.actor() OR studio_cloud.project_role(project_id) = 'owner');
CREATE POLICY member_update ON studio_cloud.members FOR UPDATE
  USING (studio_cloud.project_role(project_id) = 'owner');
CREATE POLICY member_delete ON studio_cloud.members FOR DELETE USING (studio_cloud.project_role(project_id) = 'owner');

CREATE POLICY invite_owner ON studio_cloud.invitations
  USING (studio_cloud.project_role(project_id) = 'owner');

CREATE POLICY revision_read ON studio_cloud.revisions FOR SELECT USING (studio_cloud.can_copy(project_id));
CREATE POLICY revision_write ON studio_cloud.revisions FOR INSERT WITH CHECK (
  author_id = studio_cloud.actor() AND studio_cloud.can_copy(project_id)
  AND studio_cloud.project_role(project_id) IN ('owner', 'editor'));

CREATE POLICY asset_read ON studio_cloud.assets FOR SELECT USING (studio_cloud.can_copy(project_id));
CREATE POLICY asset_write ON studio_cloud.assets FOR INSERT WITH CHECK (
  studio_cloud.can_copy(project_id) AND studio_cloud.project_role(project_id) IN ('owner', 'editor', 'contributor'));

CREATE POLICY message_read ON studio_cloud.messages FOR SELECT USING (studio_cloud.project_role(project_id) IS NOT NULL);
CREATE POLICY message_write ON studio_cloud.messages FOR INSERT WITH CHECK (
  author_id = studio_cloud.actor() AND studio_cloud.project_role(project_id) IN ('owner', 'editor', 'contributor'));

CREATE POLICY presence_read ON studio_cloud.presence FOR SELECT USING (studio_cloud.project_role(project_id) IS NOT NULL);
CREATE POLICY presence_write ON studio_cloud.presence FOR ALL USING (
  user_id = studio_cloud.actor() AND studio_cloud.project_role(project_id) IS NOT NULL)
  WITH CHECK (user_id = studio_cloud.actor() AND studio_cloud.project_role(project_id) IS NOT NULL);

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA studio_cloud FROM PUBLIC;
GRANT USAGE ON SCHEMA studio_cloud TO studio_cloud_api;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA studio_cloud TO studio_cloud_api;
GRANT SELECT, INSERT, DELETE ON studio_cloud.projects TO studio_cloud_api;
GRANT UPDATE (title, revision, updated_at) ON studio_cloud.projects TO studio_cloud_api;
GRANT SELECT, INSERT ON studio_cloud.documents TO studio_cloud_api;
GRANT UPDATE (contents) ON studio_cloud.documents TO studio_cloud_api;
GRANT SELECT, DELETE ON studio_cloud.members TO studio_cloud_api;
GRANT UPDATE (role, export_allowed) ON studio_cloud.members TO studio_cloud_api;
GRANT SELECT, INSERT, DELETE ON studio_cloud.invitations TO studio_cloud_api;
GRANT SELECT, INSERT ON studio_cloud.assets, studio_cloud.revisions, studio_cloud.messages TO studio_cloud_api;
GRANT SELECT, INSERT, UPDATE ON studio_cloud.presence TO studio_cloud_api;

COMMIT;
