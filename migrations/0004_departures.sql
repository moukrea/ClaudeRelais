-- Tickets keep their original author. A removed identifier must never be
-- assigned to someone else (including by an old client issuing an invite).
CREATE TABLE departures (
  account TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id),
  removed INTEGER NOT NULL
);
CREATE TRIGGER remove_member AFTER INSERT ON departures BEGIN
  DELETE FROM credentials WHERE account=NEW.account;
  DELETE FROM memberships WHERE account=NEW.account;
END;
CREATE TRIGGER prevent_reenrollment BEFORE INSERT ON credentials
WHEN EXISTS(SELECT 1 FROM departures WHERE account=NEW.account) BEGIN
  SELECT RAISE(ABORT,'removed account');
END;
CREATE TRIGGER prevent_membership BEFORE INSERT ON memberships
WHEN EXISTS(SELECT 1 FROM departures WHERE account=NEW.account) BEGIN
  SELECT RAISE(ABORT,'removed account');
END;
