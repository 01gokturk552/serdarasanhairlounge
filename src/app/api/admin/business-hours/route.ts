import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";

const hoursSchema = z.object({
  hours: z.array(z.object({
    weekday: z.number().int().min(0).max(6),
    isClosed: z.boolean(),
    openTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
    closeTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
    breakStart: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
    breakEnd: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
  })).length(7)
    .refine((days) => new Set(days.map((day) => day.weekday)).size === 7)
    .refine((days) => days.every((day) => Boolean(day.breakStart) === Boolean(day.breakEnd)), {
      message: "Mola başlangıç ve bitiş saatlerini birlikte girin.",
    })
    .refine((days) => days.every((day) => (
      day.isClosed || Boolean(day.openTime && day.closeTime && day.closeTime > day.openTime)
    )), { message: "Açık günlerde kapanış saati açılış saatinden sonra olmalı." })
    .refine((days) => days.every((day) => (
      !day.breakStart || !day.breakEnd || !day.openTime || !day.closeTime
      || day.breakStart >= day.openTime && day.breakEnd <= day.closeTime
    )), { message: "Mola çalışma saatleri içinde olmalı." }),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  try {
    const result = await getPool().query(
      `SELECT weekday, is_closed, open_time::text, close_time::text, break_start::text, break_end::text
       FROM business_hours ORDER BY weekday`,
    );
    return NextResponse.json({ hours: result.rows });
  } catch (error) {
    console.error("Could not load business hours.", error);
    return NextResponse.json({ error: "Çalışma saatleri yüklenemedi." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const parsed = hoursSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Haftalık çalışma saatlerini kontrol edin." }, { status: 400 });
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    for (const day of parsed.data.hours) {
      if (!day.isClosed && (!day.openTime || !day.closeTime || day.closeTime <= day.openTime)) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Açık günlerde kapanış saati açılış saatinden sonra olmalı." }, { status: 400 });
      }
      await client.query(
        `INSERT INTO business_hours (weekday, is_closed, open_time, close_time, break_start, break_end)
         VALUES ($1, $2, $3::time, $4::time, $5::time, $6::time)
         ON CONFLICT (weekday) DO UPDATE SET
           is_closed = EXCLUDED.is_closed,
           open_time = EXCLUDED.open_time,
           close_time = EXCLUDED.close_time,
           break_start = EXCLUDED.break_start,
           break_end = EXCLUDED.break_end`,
        [day.weekday, day.isClosed, day.openTime, day.closeTime, day.breakStart, day.breakEnd],
      );
    }
    await client.query("COMMIT");
    return NextResponse.json({ success: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Could not save business hours.", error);
    return NextResponse.json({ error: "Çalışma saatleri kaydedilemedi." }, { status: 500 });
  } finally {
    client.release();
  }
}
