-- 0319: allow Telegram Pastor leave requests without a portal login.
--
-- Telegram links can sit on the Pastor's people record and chat id only (no
-- Directus user account). A Pastor leave row therefore has no requester_user;
-- the requester_person and branch remain mandatory and drive notifications,
-- scoping and approval. Idempotent.
-- Rollback: rollback/20270102_0319_leave_pastor_requester.down.sql

ALTER TABLE leave_requests
  ALTER COLUMN requester_user DROP NOT NULL;

COMMENT ON COLUMN leave_requests.requester_user IS
  'Directus user who filed the request; NULL for Telegram filings by a linked Pastor without a portal login (0319).';
