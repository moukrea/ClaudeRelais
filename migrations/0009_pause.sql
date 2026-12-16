-- A general pause set by the administrator: no ticket is claimed or resumed
-- while it lasts. Answers, approvals and notes are still recorded.
ALTER TABLE installation ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
