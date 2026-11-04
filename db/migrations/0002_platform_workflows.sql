CREATE TABLE customer_verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  code_hash text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('customer_access')),
  expires_at timestamptz NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 6),
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE appointments
  ADD COLUMN whatsapp_consent_at timestamptz;

CREATE INDEX customer_verification_codes_phone_idx
  ON customer_verification_codes(phone, created_at DESC);

ALTER TABLE notifications
  ADD COLUMN scheduled_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  ADD COLUMN last_error text,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN recipient_phone text,
  ADD COLUMN template_name text,
  ADD COLUMN template_parameters jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN notification_type text;

CREATE INDEX notifications_queue_idx
  ON notifications(status, scheduled_at)
  WHERE status = 'queued';
CREATE UNIQUE INDEX notifications_appointment_type_unique_idx
  ON notifications(appointment_id, notification_type)
  WHERE appointment_id IS NOT NULL AND notification_type IS NOT NULL;

ALTER TABLE waiting_list
  ADD COLUMN offered_at timestamptz,
  ADD COLUMN offer_expires_at timestamptz,
  ADD COLUMN offer_token_hash text;

ALTER TABLE employee_leaves
  ADD CONSTRAINT employee_leaves_no_overlap
  EXCLUDE USING gist (
    employee_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  );

CREATE INDEX appointments_status_start_idx
  ON appointments(status, starts_at);

CREATE UNIQUE INDEX waiting_list_customer_slot_unique_idx
  ON waiting_list(customer_id, service_id, preferred_start, preferred_end)
  WHERE status IN ('waiting', 'contacted');
