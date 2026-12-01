import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";
import { queueAppointmentUpdate, queueWaitlistOffers } from "@/lib/notifications";
import { normalizePhone } from "@/lib/phone";

const rangeSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
const moveSchema = z.object({
  appointmentId: z.string().uuid(),
  employeeId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
});

const createSchema = z.object({
  employeeId: z.string().uuid(),
  serviceId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(10).max(24),
  note: z.string().trim().max(500).default(""),
});

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  const parsed = rangeSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Takvim tarihi geçersiz." }, { status: 400 });
  const date = new Date(`${parsed.data.date}T00:00:00.000Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== parsed.data.date) {
    return NextResponse.json({ error: "Geçerli bir tarih seçin." }, { status: 400 });
  }
  try {
    const [appointments, employees, services] = await Promise.all([
      getPool().query(
        `SELECT appointments.id, appointments.booking_number, appointments.customer_name,
                appointments.starts_at, appointments.ends_at, appointments.status,
                appointments.employee_id, employees.full_name AS employee_name,
                services.name AS service_name, appointments.service_price_cents
         FROM appointments
         JOIN employees ON employees.id = appointments.employee_id
         JOIN services ON services.id = appointments.service_id
         CROSS JOIN business_settings settings
         WHERE settings.id = 1
           AND (appointments.starts_at AT TIME ZONE settings.timezone)::date = $1::date
           AND ($2::text = 'admin' OR appointments.employee_id = $3::uuid)
         ORDER BY appointments.starts_at`,
        [parsed.data.date, user.role, user.employee_id],
      ),
      getPool().query(
        `SELECT id, full_name FROM employees
         WHERE is_active = true AND ($1::text = 'admin' OR id = $2::uuid)
         ORDER BY full_name`,
        [user.role, user.employee_id],
      ),
      getPool().query(
        `SELECT id, name, price_cents, duration_minutes
         FROM services WHERE is_active = true ORDER BY name`,
      ),
    ]);
    return NextResponse.json({
      appointments: appointments.rows,
      employees: employees.rows,
      services: services.rows,
    });
  } catch (error) {
    console.error("Could not load appointment calendar.", error);
    return NextResponse.json({ error: "Takvim yüklenemedi." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  if (process.env.PRIVACY_NOTICE_READY !== "true" || !process.env.PRIVACY_NOTICE_VERSION) {
    return NextResponse.json({ error: "KVKK aydınlatma ayarı tamamlanmadan randevu oluşturulamaz." }, { status: 503 });
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Yeni randevu bilgileri geçersiz." }, { status: 400 });
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return NextResponse.json({ error: "Geçerli bir telefon numarası girin." }, { status: 400 });
  if (user.role === "staff" && parsed.data.employeeId !== user.employee_id) {
    return NextResponse.json({ error: "Personel yalnızca kendi takvimine randevu ekleyebilir." }, { status: 403 });
  }

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [parsed.data.employeeId]);
    const available = await client.query(
      `WITH proposed AS (
         SELECT $1::uuid AS employee_id, $2::uuid AS service_id, $3::timestamptz AS starts_at,
                services.duration_minutes, settings.timezone,
                ($3::timestamptz AT TIME ZONE settings.timezone)::date AS local_date,
                ($3::timestamptz AT TIME ZONE settings.timezone)::time AS local_start,
                EXTRACT(DOW FROM $3::timestamptz AT TIME ZONE settings.timezone)::smallint AS weekday,
                services.price_cents
         FROM services CROSS JOIN business_settings settings
         WHERE services.id = $2 AND services.is_active = true AND settings.id = 1
       )
       SELECT proposed.*
       FROM proposed
       JOIN employees employee ON employee.id = proposed.employee_id AND employee.is_active = true
       JOIN employee_schedules schedule ON schedule.employee_id = employee.id AND schedule.weekday = proposed.weekday
       JOIN business_hours business ON business.weekday = proposed.weekday AND business.is_closed = false
       WHERE proposed.starts_at > now() AND proposed.starts_at <= now() + interval '60 days'
         AND EXTRACT(second FROM proposed.local_start) = 0
         AND EXTRACT(minute FROM proposed.local_start)::int % 15 = 0
         AND proposed.local_start >= GREATEST(schedule.start_time, business.open_time)
         AND proposed.local_start + proposed.duration_minutes * interval '1 minute'
             <= LEAST(schedule.end_time, business.close_time)
         AND NOT (schedule.break_start IS NOT NULL AND tstzrange(
           proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
         ) && tstzrange(
           (proposed.local_date + schedule.break_start) AT TIME ZONE proposed.timezone,
           (proposed.local_date + schedule.break_end) AT TIME ZONE proposed.timezone, '[)'
         ))
         AND NOT (business.break_start IS NOT NULL AND tstzrange(
           proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
         ) && tstzrange(
           (proposed.local_date + business.break_start) AT TIME ZONE proposed.timezone,
           (proposed.local_date + business.break_end) AT TIME ZONE proposed.timezone, '[)'
         ))
         AND NOT EXISTS (
           SELECT 1 FROM employee_leaves leaves
           WHERE leaves.employee_id = proposed.employee_id
             AND tstzrange(leaves.starts_at, leaves.ends_at, '[)') && tstzrange(
               proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
             )
         )
         AND NOT EXISTS (
           SELECT 1 FROM appointments busy
           WHERE busy.employee_id = proposed.employee_id AND busy.status IN ('pending', 'confirmed')
             AND tstzrange(busy.starts_at, busy.ends_at, '[)') && tstzrange(
               proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
             )
         )`,
      [parsed.data.employeeId, parsed.data.serviceId, parsed.data.startsAt],
    );
    if (!available.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Seçilen saat personelin uygun saatleri içinde değil veya dolu." }, { status: 409 });
    }

    const customer = await client.query(
      `INSERT INTO customers (first_name, last_name, phone)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone) DO UPDATE SET updated_at = now()
       RETURNING id`,
      [parsed.data.firstName, parsed.data.lastName, phone],
    );
    const bookingNumber = `SA-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const row = available.rows[0];
    const appointment = await client.query(
      `INSERT INTO appointments (
         booking_number, customer_id, customer_name, employee_id, service_id,
         service_price_cents, starts_at, ends_at, status, note,
         privacy_consent_at, privacy_notice_version
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7,
         $7::timestamptz + $8::int * interval '1 minute',
         'confirmed', $9, now(), $10)
       RETURNING id, booking_number, starts_at, ends_at`,
      [
        bookingNumber, customer.rows[0].id,
        `${parsed.data.firstName} ${parsed.data.lastName}`,
        parsed.data.employeeId, parsed.data.serviceId, Number(row.price_cents),
        parsed.data.startsAt, Number(row.duration_minutes), parsed.data.note,
        process.env.PRIVACY_NOTICE_VERSION,
      ],
    );
    await client.query("COMMIT");
    return NextResponse.json({ appointment: appointment.rows[0] }, { status: 201 });
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23P01") {
      return NextResponse.json({ error: "Bu saat başka bir randevu tarafından alındı." }, { status: 409 });
    }
    console.error("Could not create admin appointment.", error);
    return NextResponse.json({ error: "Randevu oluşturulamadı." }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  const parsed = moveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Yeni randevu saati geçersiz." }, { status: 400 });
  if (user.role === "staff" && parsed.data.employeeId !== user.employee_id) {
    return NextResponse.json({ error: "Personel yalnızca kendi takvimini değiştirebilir." }, { status: 403 });
  }

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(
      `SELECT appointments.id, appointments.employee_id, appointments.status, appointments.starts_at,
              appointments.service_id, services.duration_minutes
       FROM appointments JOIN services ON services.id = appointments.service_id
       WHERE appointments.id = $1 FOR UPDATE OF appointments`,
      [parsed.data.appointmentId],
    );
    const appointment = current.rows[0];
    if (!appointment || (user.role === "staff" && appointment.employee_id !== user.employee_id)) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Randevu bulunamadı." }, { status: 404 });
    }
    if (!["pending", "confirmed"].includes(appointment.status) || new Date(appointment.starts_at) <= new Date()) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Yalnızca gelecekteki aktif randevular taşınabilir." }, { status: 409 });
    }

    const lockIds = [...new Set([appointment.employee_id, parsed.data.employeeId])].sort();
    for (const employeeId of lockIds) {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [employeeId]);
    }
    const available = await client.query(
      `WITH proposed AS (
         SELECT appointments.id AS appointment_id, $2::uuid AS employee_id, $3::timestamptz AS starts_at,
                services.duration_minutes, settings.timezone,
                ($3::timestamptz AT TIME ZONE settings.timezone)::date AS local_date,
                ($3::timestamptz AT TIME ZONE settings.timezone)::time AS local_start,
                EXTRACT(DOW FROM $3::timestamptz AT TIME ZONE settings.timezone)::smallint AS weekday
         FROM appointments JOIN services ON services.id = appointments.service_id
         CROSS JOIN business_settings settings
         WHERE appointments.id = $1 AND settings.id = 1
       )
       SELECT 1 FROM proposed
       JOIN employees ON employees.id = proposed.employee_id AND employees.is_active = true
       JOIN employee_schedules schedule ON schedule.employee_id = proposed.employee_id AND schedule.weekday = proposed.weekday
       JOIN business_hours business ON business.weekday = proposed.weekday AND business.is_closed = false
       WHERE proposed.starts_at > now() AND proposed.starts_at <= now() + interval '60 days'
         AND EXTRACT(second FROM proposed.local_start) = 0
         AND EXTRACT(minute FROM proposed.local_start)::int % 15 = 0
         AND proposed.local_start >= GREATEST(schedule.start_time, business.open_time)
         AND proposed.local_start + proposed.duration_minutes * interval '1 minute'
             <= LEAST(schedule.end_time, business.close_time)
         AND NOT (schedule.break_start IS NOT NULL AND tstzrange(
           proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
         ) && tstzrange(
           (proposed.local_date + schedule.break_start) AT TIME ZONE proposed.timezone,
           (proposed.local_date + schedule.break_end) AT TIME ZONE proposed.timezone, '[)'
         ))
         AND NOT (business.break_start IS NOT NULL AND tstzrange(
           proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
         ) && tstzrange(
           (proposed.local_date + business.break_start) AT TIME ZONE proposed.timezone,
           (proposed.local_date + business.break_end) AT TIME ZONE proposed.timezone, '[)'
         ))
         AND NOT EXISTS (
           SELECT 1 FROM employee_leaves leaves
           WHERE leaves.employee_id = proposed.employee_id
             AND tstzrange(leaves.starts_at, leaves.ends_at, '[)') && tstzrange(
               proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
             )
         )
         AND NOT EXISTS (
           SELECT 1 FROM appointments busy
           WHERE busy.id <> proposed.appointment_id AND busy.employee_id = proposed.employee_id
             AND busy.status IN ('pending', 'confirmed')
             AND tstzrange(busy.starts_at, busy.ends_at, '[)') && tstzrange(
               proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
             )
         )`,
      [appointment.id, parsed.data.employeeId, parsed.data.startsAt],
    );
    if (!available.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Seçilen saat personelin uygun çalışma saatleri içinde değil." }, { status: 409 });
    }
    await queueWaitlistOffers(client, appointment.id);
    const moved = await client.query(
      `UPDATE appointments SET employee_id = $2, starts_at = $3,
         ends_at = $3::timestamptz + $4::int * interval '1 minute', updated_at = now()
       WHERE id = $1 RETURNING starts_at, ends_at`,
      [appointment.id, parsed.data.employeeId, parsed.data.startsAt, appointment.duration_minutes],
    );
    await queueAppointmentUpdate(client, appointment.id, "rescheduled");
    await client.query("COMMIT");
    return NextResponse.json({
      success: true,
      startsAt: new Date(moved.rows[0].starts_at).toISOString(),
      endsAt: new Date(moved.rows[0].ends_at).toISOString(),
    });
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23P01") {
      return NextResponse.json({ error: "Bu saat başka bir randevu tarafından alındı." }, { status: 409 });
    }
    console.error("Could not move appointment in calendar.", error);
    return NextResponse.json({ error: "Randevu taşınamadı." }, { status: 500 });
  } finally {
    client.release();
  }
}
