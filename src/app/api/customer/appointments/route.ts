import { NextResponse } from "next/server";
import { z } from "zod";
import { getCustomerPhone } from "@/lib/customer-session";
import { phoneDigits } from "@/lib/phone";
import { getPool } from "@/lib/db";
import { queueAppointmentUpdate, queueWaitlistOffers } from "@/lib/notifications";

const cancelSchema = z.object({
  action: z.literal("cancel"),
  appointmentId: z.string().uuid(),
});
const rescheduleSchema = z.object({
  action: z.literal("reschedule"),
  appointmentId: z.string().uuid(),
  employeeId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
});
const appointmentActionSchema = z.discriminatedUnion("action", [cancelSchema, rescheduleSchema]);

export async function GET() {
  const phone = await getCustomerPhone();
  if (!phone) return NextResponse.json({ error: "Telefonunuzu doğrulayın." }, { status: 401 });
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }
  try {
    const result = await getPool().query(
      `SELECT appointments.id, appointments.booking_number, appointments.customer_name,
              appointments.starts_at, appointments.ends_at, appointments.status,
              appointments.service_id, appointments.employee_id, services.name AS service_name,
              employees.full_name AS employee_name, appointments.service_price_cents,
              reviews.id AS review_id
       FROM customers
       JOIN appointments ON appointments.customer_id = customers.id
       JOIN services ON services.id = appointments.service_id
       JOIN employees ON employees.id = appointments.employee_id
       LEFT JOIN reviews ON reviews.appointment_id = appointments.id
       WHERE regexp_replace(customers.phone, '[^0-9]', '', 'g') = $1
       ORDER BY appointments.starts_at DESC LIMIT 100`,
      [phoneDigits(phone)],
    );
    return NextResponse.json({ appointments: result.rows });
  } catch (error) {
    console.error("Could not load customer appointments.", error);
    return NextResponse.json({ error: "Randevular yüklenemedi." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const phone = await getCustomerPhone();
  if (!phone) return NextResponse.json({ error: "Telefonunuzu doğrulayın." }, { status: 401 });
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("action" in body)) {
    return NextResponse.json({ error: "İşlem bilgisi geçersiz." }, { status: 400 });
  }
  const parsed = appointmentActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Randevu bilgilerini kontrol edin." }, { status: 400 });
  }

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const appointmentId = parsed.data.appointmentId;
    const current = await client.query(
      `SELECT appointments.id, appointments.status, appointments.starts_at, appointments.employee_id,
              appointments.service_id, services.duration_minutes, customers.phone
       FROM appointments JOIN customers ON customers.id = appointments.customer_id
       JOIN services ON services.id = appointments.service_id
       WHERE appointments.id = $1 AND regexp_replace(customers.phone, '[^0-9]', '', 'g') = $2
       FOR UPDATE OF appointments`,
      [appointmentId, phoneDigits(phone)],
    );
    const appointment = current.rows[0];
    if (!appointment) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Randevu bulunamadı." }, { status: 404 });
    }

    if (parsed.data.action === "cancel") {
      if (!["pending", "confirmed"].includes(appointment.status) || new Date(appointment.starts_at) <= new Date()) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Bu randevu artık iptal edilemez." }, { status: 409 });
      }
      await client.query(
        "UPDATE appointments SET status = 'cancelled', updated_at = now() WHERE id = $1",
        [appointment.id],
      );
      await queueAppointmentUpdate(client, appointment.id, "cancelled");
      await queueWaitlistOffers(client, appointment.id);
      await client.query("COMMIT");
      return NextResponse.json({ success: true });
    }

    const { employeeId, startsAt } = parsed.data;
    if (!["pending", "confirmed"].includes(appointment.status) || new Date(appointment.starts_at) <= new Date()) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Bu randevu artık değiştirilemez." }, { status: 409 });
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [employeeId]);
    const valid = await client.query(
      `WITH proposed AS (
         SELECT $1::uuid AS appointment_id, $2::uuid AS employee_id, $3::timestamptz AS starts_at,
                service.duration_minutes, settings.timezone,
                ( $3::timestamptz AT TIME ZONE settings.timezone)::date AS local_date,
                ( $3::timestamptz AT TIME ZONE settings.timezone)::time AS local_start,
                EXTRACT(DOW FROM $3::timestamptz AT TIME ZONE settings.timezone)::smallint AS weekday,
                appointment.service_id
         FROM appointments appointment
         JOIN services service ON service.id = appointment.service_id
         CROSS JOIN business_settings settings
         WHERE appointment.id = $1 AND settings.id = 1
       )
       SELECT 1 FROM proposed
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
           SELECT 1 FROM employee_leaves leaves WHERE leaves.employee_id = proposed.employee_id
             AND tstzrange(leaves.starts_at, leaves.ends_at, '[)') && tstzrange(
               proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
             )
         )
         AND NOT EXISTS (
           SELECT 1 FROM appointments busy WHERE busy.id <> proposed.appointment_id
             AND busy.employee_id = proposed.employee_id AND busy.status IN ('pending', 'confirmed')
             AND tstzrange(busy.starts_at, busy.ends_at, '[)') && tstzrange(
               proposed.starts_at, proposed.starts_at + proposed.duration_minutes * interval '1 minute', '[)'
             )
         )`,
      [appointment.id, employeeId, startsAt],
    );
    if (!valid.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Seçilen saat artık uygun değil." }, { status: 409 });
    }
    await queueWaitlistOffers(client, appointment.id);
    const updated = await client.query(
      `UPDATE appointments SET employee_id = $2, starts_at = $3,
         ends_at = $3::timestamptz + $4::int * interval '1 minute', updated_at = now()
       WHERE id = $1 RETURNING starts_at, ends_at`,
      [appointment.id, employeeId, startsAt, appointment.duration_minutes],
    );
    await queueAppointmentUpdate(client, appointment.id, "rescheduled");
    await client.query("COMMIT");
    return NextResponse.json({
      success: true,
      appointment: {
        startsAt: new Date(updated.rows[0].starts_at).toISOString(),
        endsAt: new Date(updated.rows[0].ends_at).toISOString(),
      },
    });
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23P01") {
      return NextResponse.json({ error: "Seçilen saat başka bir randevu tarafından alındı." }, { status: 409 });
    }
    console.error("Could not update customer appointment.", error);
    return NextResponse.json({ error: "Randevu güncellenemedi." }, { status: 500 });
  } finally {
    client.release();
  }
}
