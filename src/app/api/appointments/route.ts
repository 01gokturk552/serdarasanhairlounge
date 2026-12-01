import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getPool } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";

const appointmentSchema = z.object({
  serviceId: z.string().uuid(),
  employeeId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(10).max(24),
  note: z.string().trim().max(500).default(""),
  privacyConsent: z.literal(true),
  whatsappConsent: z.boolean().default(false),
});

export async function POST(request: Request) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }
  if (process.env.PRIVACY_NOTICE_READY !== "true" || !process.env.PRIVACY_NOTICE_VERSION) {
    return NextResponse.json(
      { error: "Randevu sistemi, KVKK aydınlatma metni gözden geçirilip yapılandırıldıktan sonra açılacaktır." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçerli bir istek gönderin." }, { status: 400 });
  }

  const parsed = appointmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Bilgileri kontrol edip tekrar deneyin." }, { status: 400 });
  }

  const input = parsed.data;
  const phone = normalizePhone(input.phone);
  if (!phone) {
    return NextResponse.json({ error: "Geçerli bir telefon numarası girin." }, { status: 400 });
  }

  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [input.employeeId]);

    const validation = await client.query(
      `WITH booking AS (
         SELECT $1::timestamptz AS starts_at, $2::uuid AS employee_id, $3::uuid AS service_id
       ),
       local_time AS (
         SELECT
           booking.*,
           settings.timezone,
           (booking.starts_at AT TIME ZONE settings.timezone)::date AS local_date,
           (booking.starts_at AT TIME ZONE settings.timezone)::time AS local_start,
           service.duration_minutes,
           EXTRACT(DOW FROM booking.starts_at AT TIME ZONE settings.timezone)::smallint AS weekday
         FROM booking
         CROSS JOIN business_settings settings
         JOIN services service ON service.id = booking.service_id AND service.is_active = true
         JOIN employees employee
           ON employee.id = booking.employee_id
           AND employee.is_active = true
           AND employee.whatsapp_phone IS NOT NULL
         WHERE settings.id = 1
       )
       SELECT
         local_time.starts_at,
         local_time.duration_minutes,
         service.price_cents,
         service.name AS service_name,
         employee.full_name AS employee_name,
         employee.whatsapp_phone AS employee_phone,
         local_time.local_date,
         local_time.local_start,
         local_time.timezone
       FROM local_time
       JOIN services service ON service.id = local_time.service_id AND service.is_active = true
       JOIN employees employee ON employee.id = local_time.employee_id AND employee.is_active = true
       JOIN business_hours business ON business.weekday = local_time.weekday AND business.is_closed = false
       JOIN employee_schedules schedule
         ON schedule.employee_id = local_time.employee_id AND schedule.weekday = local_time.weekday
       WHERE local_time.starts_at > now()
         AND local_time.starts_at <= now() + interval '60 days'
         AND EXTRACT(second FROM local_time.local_start) = 0
         AND EXTRACT(minute FROM local_time.local_start)::int % 15 = 0
         AND local_time.local_start >= GREATEST(business.open_time, schedule.start_time)
         AND local_time.local_start + local_time.duration_minutes * interval '1 minute'
           <= LEAST(business.close_time, schedule.end_time)
         AND NOT (
           schedule.break_start IS NOT NULL
           AND tstzrange(
             local_time.starts_at,
             local_time.starts_at + local_time.duration_minutes * interval '1 minute',
             '[)'
           ) && tstzrange(
             (local_time.local_date + schedule.break_start) AT TIME ZONE local_time.timezone,
             (local_time.local_date + schedule.break_end) AT TIME ZONE local_time.timezone,
             '[)'
           )
         )
         AND NOT (
           business.break_start IS NOT NULL
           AND tstzrange(
             local_time.starts_at,
             local_time.starts_at + local_time.duration_minutes * interval '1 minute',
             '[)'
           ) && tstzrange(
             (local_time.local_date + business.break_start) AT TIME ZONE local_time.timezone,
             (local_time.local_date + business.break_end) AT TIME ZONE local_time.timezone,
             '[)'
           )
         )
         AND NOT EXISTS (
           SELECT 1
           FROM employee_leaves leaves
           WHERE leaves.employee_id = local_time.employee_id
             AND tstzrange(leaves.starts_at, leaves.ends_at, '[)') && tstzrange(
               local_time.starts_at,
               local_time.starts_at + local_time.duration_minutes * interval '1 minute',
               '[)'
             )
         )
         AND NOT EXISTS (
           SELECT 1
           FROM appointments appointment
           WHERE appointment.employee_id = local_time.employee_id
             AND appointment.status IN ('pending', 'confirmed')
             AND tstzrange(appointment.starts_at, appointment.ends_at, '[)') && tstzrange(
               local_time.starts_at,
               local_time.starts_at + local_time.duration_minutes * interval '1 minute',
               '[)'
             )
         )`,
      [input.startsAt, input.employeeId, input.serviceId],
    );

    if (!validation.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Bu saat artık müsait değil. Lütfen başka bir saat seçin." }, { status: 409 });
    }

    const customer = await client.query(
      `INSERT INTO customers (first_name, last_name, phone)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone) DO UPDATE SET updated_at = now()
       RETURNING id`,
      [input.firstName, input.lastName, phone],
    );
    const duration = Number(validation.rows[0].duration_minutes);
    const bookingNumber = `SA-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const appointment = await client.query(
      `INSERT INTO appointments (
         booking_number, customer_id, customer_name, employee_id, service_id, service_price_cents,
         starts_at, ends_at, note, privacy_consent_at, privacy_notice_version, whatsapp_consent_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7::timestamptz,
         $7::timestamptz + $8::int * interval '1 minute', $9, now(), $10,
         CASE WHEN $11::boolean THEN now() ELSE NULL END
       )
       RETURNING id, booking_number, starts_at, ends_at`,
      [
        bookingNumber,
        customer.rows[0].id,
        `${input.firstName} ${input.lastName}`,
        input.employeeId,
        input.serviceId,
        Number(validation.rows[0].price_cents),
        input.startsAt,
        duration,
        input.note,
        process.env.PRIVACY_NOTICE_VERSION,
        input.whatsappConsent,
      ],
    );

    const bookedWaitlistEntries = await client.query(
      `UPDATE waiting_list SET status = 'booked'
       WHERE customer_id = $1 AND service_id = $2 AND status IN ('waiting', 'contacted')
         AND preferred_start <= $3 AND preferred_end >= $4
         AND (employee_id IS NULL OR employee_id = $5)
       RETURNING id`,
      [
        customer.rows[0].id,
        input.serviceId,
        appointment.rows[0].starts_at,
        appointment.rows[0].ends_at,
        input.employeeId,
      ],
    );
    for (const waitlistEntry of bookedWaitlistEntries.rows) {
      await client.query(
        `UPDATE notifications SET status = 'skipped', last_error = 'Customer booked an available slot.',
           updated_at = now()
         WHERE status = 'queued' AND notification_type = $1`,
        [`waitlist_offer:${waitlistEntry.id}`],
      );
    }

    if (input.whatsappConsent) {
      const appointmentTime = new Intl.DateTimeFormat("tr-TR", {
        dateStyle: "long",
        timeStyle: "short",
        timeZone: validation.rows[0].timezone,
      }).format(new Date(appointment.rows[0].starts_at));
      await client.query(
        `INSERT INTO notifications (
           appointment_id, channel, status, message, recipient_phone, template_name,
           template_parameters, notification_type
         )
         VALUES ($1, 'whatsapp', 'queued', $2, $3, $4, $5::jsonb, 'booking_confirmation')
         ON CONFLICT (appointment_id, notification_type)
           WHERE appointment_id IS NOT NULL AND notification_type IS NOT NULL DO NOTHING`,
        [
          appointment.rows[0].id,
          `Randevu ${bookingNumber} için WhatsApp onayı bekliyor.`,
          phone,
          process.env.WHATSAPP_CONFIRMATION_TEMPLATE_NAME ?? null,
          JSON.stringify([
            `${input.firstName} ${input.lastName}`,
            validation.rows[0].service_name,
            appointmentTime,
            bookingNumber,
          ]),
        ],
      );
    }

    const appointmentStart = new Intl.DateTimeFormat("tr-TR", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: validation.rows[0].timezone,
    }).format(new Date(appointment.rows[0].starts_at));
    const appointmentEnd = new Intl.DateTimeFormat("tr-TR", {
      timeStyle: "short",
      timeZone: validation.rows[0].timezone,
    }).format(new Date(appointment.rows[0].ends_at));
    const price = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" })
      .format(Number(validation.rows[0].price_cents) / 100);
    await client.query(
      `INSERT INTO notifications (
         appointment_id, channel, status, message, recipient_phone, template_name,
         template_parameters, notification_type
       )
       VALUES ($1, 'whatsapp', 'queued', $2, $3, $4, $5::jsonb, 'staff_booking')
       ON CONFLICT (appointment_id, notification_type)
         WHERE appointment_id IS NOT NULL AND notification_type IS NOT NULL DO NOTHING`,
      [
        appointment.rows[0].id,
        `Yeni randevu ${bookingNumber} için personele bildirim bekliyor.`,
        validation.rows[0].employee_phone,
        process.env.WHATSAPP_STAFF_BOOKING_TEMPLATE_NAME ?? null,
        JSON.stringify([
          `${input.firstName} ${input.lastName}`,
          phone,
          validation.rows[0].service_name,
          appointmentStart,
          appointmentEnd,
          price,
          bookingNumber,
          input.note || "Not belirtilmedi",
        ]),
      ],
    );

    await client.query("COMMIT");
    return NextResponse.json(
      {
        appointment: {
          bookingNumber: appointment.rows[0].booking_number,
          startsAt: new Date(appointment.rows[0].starts_at).toISOString(),
          endsAt: new Date(appointment.rows[0].ends_at).toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23P01") {
      return NextResponse.json({ error: "Bu saat başka bir randevu tarafından alındı." }, { status: 409 });
    }
    console.error("Could not create appointment.", error);
    return NextResponse.json({ error: "Randevu oluşturulamadı. Lütfen tekrar deneyin." }, { status: 500 });
  } finally {
    client.release();
  }
}
