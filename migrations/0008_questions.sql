-- How many questions a ticket of the project may ask before it is paused for a
-- rewrite. Without a value a project keeps two.
ALTER TABLE capacity ADD COLUMN questions INTEGER CHECK(questions BETWEEN 1 AND 100);
