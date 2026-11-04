import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";

const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  }
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Rapor tarihleri geçersiz." }, { status: 400 });
  const from = new Date(`${parsed.data.from}T00:00:00.000Z`);
  const to = new Date(`${parsed.data.to}T00:00:00.000Z`);
  if (Number.isNaN(from.valueOf()) || Number.isNaN(to.valueOf()) || to < from || to.getTime() - from.getTime() > 366 * 86400000) {
    return NextResponse.json({ error: "Rapor aralığı en fazla 366 gün olabilir." }, { status: 400 });
  }

  try {
    const [appointments, expenses] = await Promise.all([
      getPool().query(
        `SELECT appointments.booking_number, appointments.starts_at, appointments.status,
                appointments.customer_name, customers.phone, services.name AS service_name,
                employees.full_name AS employee_name, appointments.service_price_cents,
                payments.amount_cents AS paid_amount_cents, payments.method AS payment_method
         FROM appointments
         JOIN customers ON customers.id = appointments.customer_id
         JOIN services ON services.id = appointments.service_id
         JOIN employees ON employees.id = appointments.employee_id
         LEFT JOIN payments ON payments.appointment_id = appointments.id
         CROSS JOIN business_settings settings
         WHERE settings.id = 1
           AND appointments.starts_at >= ($1::date AT TIME ZONE settings.timezone)
           AND appointments.starts_at < (($2::date + interval '1 day') AT TIME ZONE settings.timezone)
         ORDER BY appointments.starts_at`,
        [parsed.data.from, parsed.data.to],
      ),
      getPool().query(
        `SELECT expenses.id, expenses.description, expenses.category, expenses.amount_cents, expenses.spent_at
         FROM expenses CROSS JOIN business_settings settings
         WHERE settings.id = 1
           AND expenses.spent_at >= ($1::date AT TIME ZONE settings.timezone)
           AND expenses.spent_at < (($2::date + interval '1 day') AT TIME ZONE settings.timezone)
         ORDER BY expenses.spent_at`,
        [parsed.data.from, parsed.data.to],
      ),
    ]);
    const rows = [
      ["Tür", "Kayıt No", "Tarih", "Durum", "Müşteri / Açıklama", "Telefon", "Hizmet / Kategori", "Personel", "Tutar (kuruş)", "Tahsilat (kuruş)", "Ödeme Türü"],
      ...appointments.rows.map((row) => [
        "Randevu", row.booking_number, row.starts_at, row.status, row.customer_name, row.phone,
        row.service_name, row.employee_name, row.service_price_cents, row.paid_amount_cents, row.payment_method,
      ]),
      ...expenses.rows.map((row) => [
        "Gider", row.id, row.spent_at, "", row.description, "", row.category, "",
        row.amount_cents, "", "",
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="salon-raporu-${parsed.data.from}-${parsed.data.to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Could not export admin report.", error);
    return NextResponse.json({ error: "Rapor dışa aktarılamadı." }, { status: 500 });
  }
}
