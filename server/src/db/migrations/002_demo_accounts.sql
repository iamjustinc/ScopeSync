-- Marks the fictional accounts created by the demo seed, so the login page can list them
-- without guessing from the shape of an email address.
ALTER TABLE users ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
UPDATE users SET is_demo = true WHERE email LIKE '%.example';
