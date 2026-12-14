-- A re-enrolled client can distinguish a new store at a previously used URL.
CREATE TABLE installation (
  id INTEGER PRIMARY KEY CHECK(id=1),
  instance TEXT NOT NULL UNIQUE
);
INSERT INTO installation (id,instance) VALUES(1,lower(hex(randomblob(16))));
