import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";

const paymentSchema = z.object({
  appointmentId: z.string().uuid(),
  method: z.enum(["cash", "card", "bank_transfer"]),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçerli bir istek gönderin." }, { status: 400 });
  }
  const parsed = paymentSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Ödeme bilgisi geçersiz." }, { status: 400 });

  try {
    const result = await getPool().query(
      `INSERT INTO payments (appointment_id, amount_cents, method, recorded_by)
       SELECT appointments.id, appointments.service_price_cents, $2, $3
       FROM appointments
       WHERE appointments.id = $1
         AND appointments.status = 'completed'
         AND ($4::text = 'admin' OR appointments.employee_id = $5::uuid)
       ON CONFLICT (appointment_id) DO NOTHING
       RETURNING id, appointment_id, amount_cents, method, paid_at`,
      [parsed.data.appointmentId, parsed.data.method, user.id, user.role, user.employee_id],
    );
    if (!result.rowCount) {
      return NextResponse.json(
        { error: "Ödeme kaydedilemedi. Randevu tamamlanmamış, erişiminiz dışında veya ödemesi zaten alınmış olabilir." },
        { status: 409 },
      );
    }
    return NextResponse.json({ payment: result.rows[0] }, { status: 201 });
  } catch (error) {
    console.error("Could not record appointment payment.", error);
    return NextResponse.json({ error: "Ödeme kaydedilemedi." }, { status: 500 });
  }
}
