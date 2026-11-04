import { NextResponse } from "next/server";
import { z } from "zod";
import { getCustomerPhone } from "@/lib/customer-session";
import { phoneDigits } from "@/lib/phone";
import { getPool } from "@/lib/db";

const waitlistSchema = z.object({
  serviceId: z.string().uuid(),
  employeeId: z.string().uuid().nullable(),
  preferredStart: z.string().datetime({ offset: true }),
  preferredEnd: z.string().datetime({ offset: true }),
}).refine((value) => new Date(value.preferredEnd) > new Date(value.preferredStart));

export async function POST(request: Request) {
  const phone = await getCustomerPhone();
  if (!phone) return NextResponse.json({ error: "Telefonunuzu doğrulayın." }, { status: 401 });
  const parsed = waitlistSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bekleme listesi bilgilerini kontrol edin." }, { status: 400 });
  const { serviceId, employeeId, preferredStart, preferredEnd } = parsed.data;
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }
  if (new Date(preferredStart) <= new Date() || new Date(preferredEnd).getTime() - Date.now() > 60 * 86400000) {
    return NextResponse.json({ error: "Tarih gelecek 60 gün içinde olmalı." }, { status: 400 });
  }

  try {
    const result = await getPool().query(
      `INSERT INTO waiting_list (customer_id, service_id, employee_id, preferred_start, preferred_end)
       SELECT customers.id, services.id, $3, $4, $5
       FROM customers CROSS JOIN services
       WHERE regexp_replace(customers.phone, '[^0-9]', '', 'g') = $1
         AND services.id = $2 AND services.is_active = true
         AND ($3::uuid IS NULL OR EXISTS (
           SELECT 1 FROM employees WHERE id = $3 AND is_active = true
         ))
       ON CONFLICT (customer_id, service_id, preferred_start, preferred_end)
         WHERE status IN ('waiting', 'contacted') DO NOTHING
       RETURNING id`,
      [phoneDigits(phone), serviceId, employeeId, preferredStart, preferredEnd],
    );
    if (!result.rowCount) {
      return NextResponse.json({ error: "İstek eklenemedi veya bu aralık için zaten listedesiniz." }, { status: 409 });
    }
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("Could not add customer to waiting list.", error);
    return NextResponse.json({ error: "Bekleme listesine eklenemedi." }, { status: 500 });
  }
}
