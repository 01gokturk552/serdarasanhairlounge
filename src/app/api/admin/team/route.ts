import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";

const scheduleSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  breakStart: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  breakEnd: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
}).refine((value) => value.endTime > value.startTime, { message: "Vardiya bitişi başlangıçtan sonra olmalı." })
  .refine((value) => Boolean(value.breakStart) === Boolean(value.breakEnd), { message: "Mola başlangıç ve bitiş saatlerini birlikte girin." })
  .refine((value) => !value.breakStart || !value.breakEnd || value.breakStart >= value.startTime && value.breakEnd <= value.endTime, {
    message: "Mola personel vardiyası içinde olmalı.",
  });

const employeeSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  specialties: z.array(z.string().trim().min(1).max(60)).max(12),
  photoUrl: z.string().url().max(2048).nullable().optional(),
  email: z.string().email().max(254),
  password: z.string().min(12).max(200),
  schedules: z.array(scheduleSchema).min(1).max(14),
}).refine((value) => new Set(value.schedules.map((schedule) => schedule.weekday)).size === value.schedules.length, {
  message: "Her gün için en fazla bir çalışma aralığı girilebilir.",
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  try {
    const result = await getPool().query(
      `SELECT employees.id, employees.full_name, employees.specialties, employees.photo_url, employees.is_active,
              users.email,
              coalesce(json_agg(json_build_object(
                'weekday', employee_schedules.weekday,
                'startTime', to_char(employee_schedules.start_time, 'HH24:MI'),
                'endTime', to_char(employee_schedules.end_time, 'HH24:MI'),
                'breakStart', to_char(employee_schedules.break_start, 'HH24:MI'),
                'breakEnd', to_char(employee_schedules.break_end, 'HH24:MI')
              )) FILTER (WHERE employee_schedules.id IS NOT NULL), '[]'::json) AS schedules
       FROM employees
       LEFT JOIN users ON users.employee_id = employees.id
       LEFT JOIN employee_schedules ON employee_schedules.employee_id = employees.id
       GROUP BY employees.id, users.email
       ORDER BY employees.full_name`,
    );
    return NextResponse.json({ employees: result.rows });
  } catch (error) {
    console.error("Could not load staff management data.", error);
    return NextResponse.json({ error: "Personel listesi yüklenemedi." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });

  const parsed = employeeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Personel bilgilerini kontrol edin." }, { status: 400 });

  const input = parsed.data;
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const employee = await client.query(
      "INSERT INTO employees (full_name, specialties, photo_url) VALUES ($1, $2, $3) RETURNING id, full_name",
      [input.fullName, input.specialties, input.photoUrl ?? null],
    );
    const passwordHash = await bcrypt.hash(input.password, 12);
    await client.query(
      "INSERT INTO users (email, password_hash, role, employee_id) VALUES ($1, $2, 'staff', $3)",
      [input.email.trim().toLowerCase(), passwordHash, employee.rows[0].id],
    );
    for (const schedule of input.schedules) {
      await client.query(
        `INSERT INTO employee_schedules (employee_id, weekday, start_time, end_time, break_start, break_end)
         VALUES ($1, $2, $3::time, $4::time, $5::time, $6::time)`,
        [
          employee.rows[0].id,
          schedule.weekday,
          schedule.startTime,
          schedule.endTime,
          schedule.breakStart ?? null,
          schedule.breakEnd ?? null,
        ],
      );
    }
    await client.query("COMMIT");
    return NextResponse.json({ employee: employee.rows[0] }, { status: 201 });
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      return NextResponse.json({ error: "Bu e-posta veya çalışma saati zaten kayıtlı." }, { status: 409 });
    }
    console.error("Could not create employee account.", error);
    return NextResponse.json({ error: "Personel kaydı oluşturulamadı." }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const parsed = z.object({ employeeId: z.string().uuid(), isActive: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Personel bilgisi geçersiz." }, { status: 400 });
  try {
    const pool = getPool();
    const result = await pool.query(
      "UPDATE employees SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING id",
      [parsed.data.employeeId, parsed.data.isActive],
    );
    if (!result.rowCount) return NextResponse.json({ error: "Personel bulunamadı." }, { status: 404 });
    await pool.query(
      "UPDATE users SET is_active = $2, updated_at = now() WHERE employee_id = $1",
      [parsed.data.employeeId, parsed.data.isActive],
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Could not update employee access.", error);
    return NextResponse.json({ error: "Personel güncellenemedi." }, { status: 500 });
  }
}
