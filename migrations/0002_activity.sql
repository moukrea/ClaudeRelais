-- Heartbeats are transient. They must not move a ticket in the list or generate audit events.
CREATE TABLE activity (
  ticket TEXT PRIMARY KEY NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  session TEXT NOT NULL,
  seen INTEGER NOT NULL
);
CREATE TRIGGER stop_activity AFTER UPDATE ON tickets
WHEN json_extract(NEW.data,'$.state') NOT IN ('working','review','landing')
  OR json_extract(NEW.data,'$.session') IS NOT json_extract(OLD.data,'$.session')
BEGIN
  DELETE FROM activity WHERE ticket=NEW.id;
END;
CREATE INDEX tickets_bundle ON tickets(json_extract(data,'$.bundle'), json_extract(data,'$.step'));
