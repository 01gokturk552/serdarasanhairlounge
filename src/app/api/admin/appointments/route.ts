import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";
import { queueAppointmentUpdate, queueWaitlistOffers } from "@/lib/notifications";

const updateSchema = z.object({
  appointmentId: z.string().uuid(),
  status: z.enum(["confirmed", "completed", "cancelled", "rejected", "no_show"]),
});

const transitions: Record<string, string[]> = {
  pending: ["confirmed", "cancelled", "rejected"],
  confirmed: ["completed", "cancelled", "no_show"],
};

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçerli bir istek gönderin." }, { status: 400 });
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Randevu bilgisi geçersiz." }, { status: 400 });

  try {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(
      "SELECT id, employee_id, status FROM appointments WHERE id = $1",
      [parsed.data.appointmentId],
      );
      const appointment = current.rows[0];
      if (!appointment || (user.role === "staff" && appointment.employee_id !== user.employee_id)) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Randevu bulunamadı." }, { status: 404 });
      }
      if (!transitions[appointment.status]?.includes(parsed.data.status)) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Bu randevu durumu için işlem yapılamaz." }, { status: 409 });
      }

      const updated = await client.query(
        `UPDATE appointments
         SET status = $1, updated_at = now()
         WHERE id = $2 AND status = $3
         RETURNING id, status`,
        [parsed.data.status, appointment.id, appointment.status],
      );
      if (!updated.rowCount) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Randevu başka bir kullanıcı tarafından güncellendi." }, { status: 409 });
      }
      if (parsed.data.status === "cancelled" || parsed.data.status === "rejected") {
        await queueAppointmentUpdate(client, appointment.id, "cancelled");
        await queueWaitlistOffers(client, appointment.id);
      }
      if (parsed.data.status === "confirmed") await queueAppointmentUpdate(client, appointment.id, "confirmed");
      await client.query("COMMIT");
      return NextResponse.json({ appointment: updated.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Could not update appointment status.", error);
    return NextResponse.json({ error: "Randevu güncellenemedi." }, { status: 500 });
  }
}
