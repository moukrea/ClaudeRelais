-- A cheap, project-scoped change detector. It also covers rights changes through
-- the authorized project list in the API. Heartbeats never wake a client.
CREATE TABLE project_activity (
  project TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL
);
INSERT INTO project_activity SELECT project,SUM(rev) FROM tickets GROUP BY project;
CREATE TRIGGER project_activity_insert AFTER INSERT ON tickets BEGIN
  INSERT INTO project_activity VALUES(NEW.project,1)
  ON CONFLICT(project) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER project_activity_update AFTER UPDATE ON tickets BEGIN
  INSERT INTO project_activity VALUES(NEW.project,1)
  ON CONFLICT(project) DO UPDATE SET version=version+1;
END;
CREATE INDEX tickets_topic ON tickets(project,json_extract(data,'$.topic'),updated DESC);
CREATE INDEX tickets_points ON tickets(project,updated DESC)
  WHERE json_extract(data,'$.point') IS NOT NULL;
