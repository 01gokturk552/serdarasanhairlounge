CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'staff')),
  employee_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'staff' AND employee_id IS NOT NULL) OR (role = 'admin' AND employee_id IS NULL))
);

CREATE TABLE auth_login_attempts (
  identifier_hash text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auth_login_attempts_window_idx ON auth_login_attempts(identifier_hash, attempted_at);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL,
  last_name text NOT NULL,
  phone text NOT NULL UNIQUE,
  email text,
  private_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  specialties text[] NOT NULL DEFAULT '{}',
  photo_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users
  ADD CONSTRAINT users_employee_fk
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX users_employee_unique_idx ON users(employee_id) WHERE employee_id IS NOT NULL;

CREATE TABLE services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  image_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE business_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name text NOT NULL DEFAULT 'Serdar Asan Hair Lounge',
  logo_url text,
  phone text,
  address text,
  maps_url text,
  instagram_url text,
  whatsapp_phone text,
  timezone text NOT NULL DEFAULT 'Europe/Istanbul',
  cancellation_policy text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO business_settings (id) VALUES (1);

CREATE TABLE business_hours (
  weekday smallint PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6),
  is_closed boolean NOT NULL DEFAULT false,
  open_time time,
  close_time time,
  break_start time,
  break_end time,
  CHECK (is_closed OR (open_time IS NOT NULL AND close_time > open_time)),
  CHECK ((break_start IS NULL AND break_end IS NULL) OR (break_start IS NOT NULL AND break_end > break_start))
);

CREATE TABLE employee_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  break_start time,
  break_end time,
  CHECK ((break_start IS NULL AND break_end IS NULL) OR (break_start IS NOT NULL AND break_end > break_start))
);

CREATE INDEX employee_schedules_lookup_idx ON employee_schedules(employee_id, weekday);
ALTER TABLE employee_schedules
  ADD CONSTRAINT employee_schedules_no_overlap
  EXCLUDE USING gist (
    employee_id WITH =,
    weekday WITH =,
    int4range(
      EXTRACT(EPOCH FROM start_time)::integer,
      EXTRACT(EPOCH FROM end_time)::integer,
      '[)'
    ) WITH &&
  );

CREATE TABLE employee_leaves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  reason text
);

CREATE INDEX employee_leaves_range_idx ON employee_leaves USING gist (employee_id, tstzrange(starts_at, ends_at, '[)'));

CREATE TABLE appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_number text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  customer_name text NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  service_id uuid NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
  service_price_cents integer NOT NULL CHECK (service_price_cents >= 0),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled', 'no_show', 'rejected')),
  note text NOT NULL DEFAULT '',
  privacy_consent_at timestamptz NOT NULL DEFAULT now(),
  privacy_notice_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointments_employee_time_excl
    EXCLUDE USING gist (employee_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
    WHERE (status IN ('pending', 'confirmed'))
);

CREATE INDEX appointments_starts_at_idx ON appointments(starts_at);
CREATE INDEX appointments_customer_idx ON appointments(customer_id, starts_at DESC);
CREATE INDEX appointments_employee_idx ON appointments(employee_id, starts_at);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE RESTRICT,
  amount_cents integer NOT NULL CHECK (amount_cents >= 0),
  method text NOT NULL CHECK (method IN ('cash', 'card', 'bank_transfer')),
  paid_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  description text NOT NULL,
  category text NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  spent_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '',
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  discount_percent smallint CHECK (discount_percent BETWEEN 1 AND 100),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  appointment_id uuid REFERENCES appointments(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email', 'in_app')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  message text NOT NULL,
  provider_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE TABLE waiting_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  preferred_start timestamptz NOT NULL,
  preferred_end timestamptz NOT NULL CHECK (preferred_end > preferred_start),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'contacted', 'booked', 'expired', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX waiting_list_slot_idx ON waiting_list(preferred_start, status);

CREATE FUNCTION enforce_verified_review() RETURNS trigger AS $$
DECLARE
  appointment_record appointments%ROWTYPE;
BEGIN
  SELECT * INTO appointment_record FROM appointments WHERE id = NEW.appointment_id;
  IF appointment_record.status <> 'completed'
     OR appointment_record.customer_id <> NEW.customer_id
     OR appointment_record.employee_id <> NEW.employee_id THEN
    RAISE EXCEPTION 'A review must reference the matching customer and employee on a completed appointment.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER reviews_require_completed_appointment
  BEFORE INSERT OR UPDATE OF appointment_id, customer_id, employee_id ON reviews
  FOR EACH ROW EXECUTE FUNCTION enforce_verified_review();
