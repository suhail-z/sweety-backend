BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM users WHERE email IS NULL OR btrim(email) = '') THEN
        RAISE EXCEPTION 'Supply real email addresses for existing users with missing emails before applying this migration.';
    END IF;
END;
$$;

ALTER TABLE users
    ALTER COLUMN email SET NOT NULL,
    ADD CONSTRAINT users_email_not_blank CHECK (btrim(email) <> '');

COMMIT;
