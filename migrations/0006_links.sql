-- The provider publishes a separate contract per consumer. This does not grant
-- access to its repository, membership list, usage or ordinary tickets.
CREATE TABLE interfaces (
  provider TEXT NOT NULL REFERENCES projects(id),
  consumer TEXT NOT NULL REFERENCES projects(id),
  space TEXT NOT NULL,
  contract TEXT NOT NULL,
  requests INTEGER NOT NULL CHECK(requests IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1,
  author TEXT NOT NULL REFERENCES accounts(id),
  updated INTEGER NOT NULL,
  CHECK(provider!=consumer),
  PRIMARY KEY(provider,consumer)
);
CREATE INDEX consumer_interfaces ON interfaces(consumer,space);
CREATE INDEX workspace_tickets ON tickets(json_extract(data,'$.workspacePlan.id'))
  WHERE json_extract(data,'$.workspacePlan') IS NOT NULL;
-- Graph validation covers sharing, workspace membership and any revocation
-- between checking a caller's scope and inserting the batch.
CREATE TRIGGER interface_added AFTER INSERT ON interfaces BEGIN
  UPDATE clock SET version=version+1 WHERE id=1;
END;
CREATE TRIGGER interface_updated AFTER UPDATE ON interfaces BEGIN
  UPDATE clock SET version=version+1 WHERE id=1;
END;
CREATE TRIGGER workspace_changed AFTER UPDATE OF spaces ON projects BEGIN
  UPDATE clock SET version=version+1 WHERE id=1;
  -- Moving either endpoint outside this sharing boundary is a revocation.
  -- Moving it back later must not resurrect a contract or a request channel.
  UPDATE interfaces SET contract='',requests=0,version=version+1,updated=unixepoch()*1000
    WHERE (provider=NEW.id OR consumer=NEW.id) AND contract!=''
      AND space NOT IN (SELECT value FROM json_each(NEW.spaces));
END;
CREATE TRIGGER role_removed AFTER DELETE ON memberships BEGIN
  UPDATE clock SET version=version+1 WHERE id=1;
END;
CREATE TRIGGER role_changed AFTER UPDATE ON memberships BEGIN
  UPDATE clock SET version=version+1 WHERE id=1;
END;
CREATE TRIGGER role_created AFTER INSERT ON memberships BEGIN
  UPDATE clock SET version=version+1 WHERE id=1;
END;
-- A project lead must notice an upstream decision even if the dependency
-- belongs to a different project. Only invalidate on public boundary changes.
CREATE TRIGGER project_unblocked AFTER UPDATE OF data ON tickets
WHEN (json_extract(NEW.data,'$.state')!=json_extract(OLD.data,'$.state')
  AND (json_extract(NEW.data,'$.state') IN ('delivered','retired') OR json_extract(OLD.data,'$.state')='retired'))
  OR json_extract(OLD.data,'$.point.kind')='request' OR NEW.action='attest'
BEGIN
  UPDATE project_activity SET version=version+1 WHERE project IN (
    SELECT t.project FROM tickets t JOIN json_each(t.data,'$.depends') d ON d.value=NEW.id
    WHERE t.project!=NEW.project AND json_extract(t.data,'$.state') NOT IN ('retired','delivered')
  );
END;
