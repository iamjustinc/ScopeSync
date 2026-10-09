-- Approved and rejected requests are terminal; a later correction is a new request
-- that references the earlier one (PRD §5.2).
ALTER TABLE client_requests ADD COLUMN follows_request_id bigint REFERENCES client_requests(id);
