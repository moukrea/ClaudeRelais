-- How many questions a ticket of the project may ask before it is paused for a
-- rewrite. Without a value a project keeps two.
ALTER TABLE capacity ADD COLUMN questions INTEGER CHECK(questions BETWEEN 1 AND 100);
-- What a question shows the person: images and one sound, stored as base64 so
-- every row stays under the size a hosted database accepts. A ticket keeps the
-- attachments of its pending question only.
CREATE TABLE media (
  ticket TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 7),
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 1048576),
  data TEXT NOT NULL,
  PRIMARY KEY(ticket, n)
);
