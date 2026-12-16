-- A project may run several tickets at once. Each ticket keeps its own
-- worktree. A delivery that finds a moved base asks for a recheck. Without a
-- row here a project keeps one active ticket.
DROP INDEX one_active_ticket;
CREATE TABLE capacity (
  project TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parallel INTEGER NOT NULL CHECK(parallel BETWEEN 1 AND 8)
);
