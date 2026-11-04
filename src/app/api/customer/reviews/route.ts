import { NextResponse } from "next/server";
import { z } from "zod";
import { getCustomerPhone } from "@/lib/customer-session";
import { phoneDigits } from "@/lib/phone";
import { getPool } from "@/lib/db";

const reviewSchema = z.object({
  appointmentId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).default(""),
});

export async function POST(request: Request) {
  const phone = await getCustomerPhone();
  if (!phone) return NextResponse.json({ error: "Telefonunuzu doğrulayın." }, { status: 401 });
  const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Yorum bilgilerini kontrol edin." }, { status: 400 });
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }
  try {
    const result = await getPool().query(
      `INSERT INTO reviews (appointment_id, customer_id, employee_id, rating, comment)
       SELECT appointments.id, appointments.customer_id, appointments.employee_id, $3, $4
       FROM appointments JOIN customers ON customers.id = appointments.customer_id
       WHERE appointments.id = $1 AND appointments.status = 'completed'
         AND regexp_replace(customers.phone, '[^0-9]', '', 'g') = $2
       RETURNING id`,
      [parsed.data.appointmentId, phoneDigits(phone), parsed.data.rating, parsed.data.comment],
    );
    if (!result.rowCount) {
      return NextResponse.json({ error: "Yalnızca size ait tamamlanmış bir randevuya yorum ekleyebilirsiniz." }, { status: 409 });
    }
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      return NextResponse.json({ error: "Bu randevu için daha önce yorum gönderdiniz." }, { status: 409 });
    }
    console.error("Could not submit customer review.", error);
    return NextResponse.json({ error: "Yorum gönderilemedi." }, { status: 500 });
  }
}
