BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM users WHERE date_of_birth IS NULL) THEN
        RAISE EXCEPTION 'Supply verified dates of birth for existing users before applying this migration. For demo seeding, use an empty development database or schema.';
    END IF;
END;
$$;

ALTER TABLE users
  ADD COLUMN role TEXT NOT NULL DEFAULT 'PATIENT' CHECK (role IN ('PATIENT', 'DOCTOR')),
  ALTER COLUMN date_of_birth SET NOT NULL,
  ADD CONSTRAINT users_date_of_birth_check CHECK (date_of_birth >= DATE '1900-01-01');

DROP INDEX users_email_unique_idx;
CREATE UNIQUE INDEX users_email_unique_idx ON users (lower(email));
CREATE INDEX users_role_full_name_idx ON users (role, full_name, id);

COMMIT;
