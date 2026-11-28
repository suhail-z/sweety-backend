BEGIN;

CREATE TABLE glucose_readings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reading_date DATE NOT NULL,
    slot TEXT NOT NULL CHECK (
        slot IN ('MORNING_FASTING', 'AFTER_BREAKFAST', 'AFTER_LUNCH', 'AFTER_DINNER')
    ),
    value_mg_dl SMALLINT NOT NULL CHECK (value_mg_dl BETWEEN 40 AND 600),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT glucose_readings_one_per_slot_per_day
        UNIQUE (user_id, reading_date, slot)
);

CREATE TRIGGER glucose_readings_set_updated_at
    BEFORE UPDATE ON glucose_readings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
