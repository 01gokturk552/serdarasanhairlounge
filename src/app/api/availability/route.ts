import { NextResponse } from "next/server";
import { z } from "zod";
import { getPool } from "@/lib/db";

const querySchema = z.object({
  serviceId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  employeeId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }

  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: "Hizmet veya tarih bilgisi geçersiz." }, { status: 400 });
  }

  const { serviceId, date, employeeId } = parsed.data;
  const validDate = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(validDate.valueOf()) || validDate.toISOString().slice(0, 10) !== date) {
    return NextResponse.json({ error: "Geçerli bir tarih seçin." }, { status: 400 });
  }

  try {
    const result = await getPool().query(
      `WITH settings AS (
         SELECT timezone FROM business_settings WHERE id = 1
       ),
       selected_service AS (
         SELECT duration_minutes FROM services WHERE id = $1 AND is_active = true
       ),
       schedule AS (
         SELECT
           e.id AS employee_id,
           e.full_name AS employee_name,
           es.start_time,
           es.end_time,
           es.break_start,
           es.break_end,
           bh.open_time AS business_open_time,
           bh.close_time AS business_close_time,
           bh.break_start AS business_break_start,
           bh.break_end AS business_break_end,
           settings.timezone,
           selected_service.duration_minutes,
           $2::date AS selected_date
         FROM employees e
         JOIN employee_schedules es ON es.employee_id = e.id
         JOIN business_hours bh ON bh.weekday = EXTRACT(DOW FROM $2::date)::smallint
         CROSS JOIN settings
         CROSS JOIN selected_service
         WHERE e.is_active = true
           AND e.whatsapp_phone IS NOT NULL
           AND es.weekday = EXTRACT(DOW FROM $2::date)::smallint
           AND bh.is_closed = false
           AND $2::date >= (now() AT TIME ZONE settings.timezone)::date
           AND $2::date <= ((now() AT TIME ZONE settings.timezone) + interval '60 days')::date
           AND ($3::uuid IS NULL OR e.id = $3::uuid)
       ),
       candidates AS (
         SELECT
           schedule.*,
           slot.starts_at,
           slot.starts_at + schedule.duration_minutes * interval '1 minute' AS ends_at
         FROM schedule
         CROSS JOIN LATERAL generate_series(
           (schedule.selected_date + GREATEST(schedule.start_time, schedule.business_open_time)) AT TIME ZONE schedule.timezone,
           (schedule.selected_date + LEAST(schedule.end_time, schedule.business_close_time)) AT TIME ZONE schedule.timezone
             - schedule.duration_minutes * interval '1 minute',
           interval '15 minutes'
         ) AS slot(starts_at)
       )
       SELECT employee_id, employee_name, starts_at
       FROM candidates
       WHERE starts_at > now()
         AND NOT (
           break_start IS NOT NULL
           AND tstzrange(starts_at, ends_at, '[)') && tstzrange(
             (selected_date + break_start) AT TIME ZONE timezone,
             (selected_date + break_end) AT TIME ZONE timezone,
             '[)'
           )
         )
         AND NOT (
           business_break_start IS NOT NULL
           AND tstzrange(starts_at, ends_at, '[)') && tstzrange(
             (selected_date + business_break_start) AT TIME ZONE timezone,
             (selected_date + business_break_end) AT TIME ZONE timezone,
             '[)'
           )
         )
         AND NOT EXISTS (
           SELECT 1
           FROM employee_leaves leaves
           WHERE leaves.employee_id = candidates.employee_id
             AND tstzrange(leaves.starts_at, leaves.ends_at, '[)') && tstzrange(starts_at, ends_at, '[)')
         )
         AND NOT EXISTS (
           SELECT 1
           FROM appointments appointments
           WHERE appointments.employee_id = candidates.employee_id
             AND appointments.status IN ('pending', 'confirmed')
             AND tstzrange(appointments.starts_at, appointments.ends_at, '[)') && tstzrange(starts_at, ends_at, '[)')
         )
       ORDER BY starts_at, employee_name`,
      [serviceId, date, employeeId ?? null],
    );
    return NextResponse.json({
      slots: result.rows.map((row) => ({
        employeeId: row.employee_id,
        employeeName: row.employee_name,
        startsAt: new Date(row.starts_at).toISOString(),
      })),
    });
  } catch (error) {
    console.error("Could not calculate appointment availability.", error);
    return NextResponse.json({ error: "Müsait saatler şu anda yüklenemiyor." }, { status: 500 });
  }
}
