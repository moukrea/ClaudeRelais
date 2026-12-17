-- Who approves the deliveries of a project: a person, or its checks and its
-- review. Without a value a person does.
ALTER TABLE capacity ADD COLUMN approval TEXT CHECK(approval IN ('person','checks'));
