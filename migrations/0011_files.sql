-- What a person joins to an answer, a correction or a note: images and sounds,
-- in base64 like the attachments of a question. `rev` is the history entry
-- that shows the file, unknown until that entry is written.
CREATE TABLE files (
  ticket TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 40),
  account TEXT NOT NULL,
  created INTEGER NOT NULL,
  rev INTEGER,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 1048576),
  data TEXT NOT NULL,
  PRIMARY KEY(ticket, n)
);
-- A large store lists its tickets, and finds those that run, without reading
-- each of them.
CREATE INDEX tickets_state ON tickets(project, json_extract(data,'$.state'), updated DESC, id);
