-- The service owns this schema. A change to a ticket and its audit event are one SQL statement.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  admin INTEGER NOT NULL DEFAULT 0 CHECK(admin IN (0,1)),
  created INTEGER NOT NULL
);
CREATE UNIQUE INDEX first_admin ON accounts(admin) WHERE admin=1;
CREATE TABLE credentials (
  id TEXT PRIMARY KEY NOT NULL,
  account TEXT NOT NULL REFERENCES accounts(id),
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('invite','device','code','web')),
  digest TEXT NOT NULL UNIQUE,
  parent TEXT REFERENCES credentials(id) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX credentials_by_parent ON credentials(parent);
CREATE INDEX credentials_by_expiry ON credentials(expires);
CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  spaces TEXT NOT NULL CHECK(json_valid(spaces)),
  summary TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
CREATE TABLE memberships (
  account TEXT NOT NULL REFERENCES accounts(id),
  project TEXT NOT NULL REFERENCES projects(id),
  role TEXT NOT NULL CHECK(role IN ('reader','member','manager')),
  PRIMARY KEY(account, project)
);
CREATE TABLE clock (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL);
INSERT INTO clock VALUES(1,0);
CREATE TABLE tickets (
  id TEXT PRIMARY KEY NOT NULL,
  project TEXT NOT NULL REFERENCES projects(id),
  author TEXT NOT NULL REFERENCES accounts(id),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL CHECK(json_valid(data)),
  actor TEXT NOT NULL,
  device TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE INDEX tickets_recent ON tickets(project, updated DESC, id);
-- A paused ticket retains its owner but frees its project's execution slot.
CREATE UNIQUE INDEX one_active_ticket ON tickets(project)
WHERE json_extract(data, '$.state') IN ('working','review','landing');
CREATE TABLE events (
  ticket TEXT NOT NULL REFERENCES tickets(id),
  rev INTEGER NOT NULL,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  device TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  PRIMARY KEY(ticket,rev)
);
CREATE TRIGGER new_ticket AFTER INSERT ON tickets BEGIN
 INSERT INTO events VALUES(NEW.id, NEW.rev,NEW.updated,NEW.actor,NEW.device,NEW.action,NEW.detail);
 UPDATE clock SET version=version+1 WHERE id=1;
END;
CREATE TRIGGER change_ticket AFTER UPDATE ON tickets BEGIN
 INSERT INTO events VALUES(NEW.id, NEW.rev,NEW.updated,NEW.actor,NEW.device,NEW.action,NEW.detail);
 UPDATE clock SET version=version+1 WHERE id=1;
END;
CREATE TABLE access_log (
 id INTEGER PRIMARY KEY,
 at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL
);
