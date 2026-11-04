import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { sendWhatsAppTemplate } from "@/lib/whatsapp";

function isAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization") ?? "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!secret || !supplied) return false;
  const expectedBuffer = Buffer.from(secret);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Zamanlanmış görev yetkisi geçersiz." }, { status: 401 });
  }
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }

  const client = await getPool().connect();
  let sent = 0;
  let failed = 0;
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO notifications (
         appointment_id, channel, status, message, recipient_phone, template_name,
         template_parameters, notification_type
       )
       SELECT appointments.id, 'whatsapp', 'queued',
              'Randevu hatırlatması: ' || appointments.booking_number,
              customers.phone, $1,
              jsonb_build_array(customers.first_name, services.name,
                to_char(appointments.starts_at AT TIME ZONE settings.timezone, 'DD.MM.YYYY HH24:MI')),
              'appointment_reminder'
       FROM appointments
       JOIN customers ON customers.id = appointments.customer_id
       JOIN services ON services.id = appointments.service_id
       CROSS JOIN business_settings settings
       WHERE settings.id = 1 AND appointments.status = 'confirmed'
         AND appointments.whatsapp_consent_at IS NOT NULL
         AND appointments.starts_at > now()
         AND appointments.starts_at <= now() + interval '24 hours'
       ON CONFLICT (appointment_id, notification_type)
         WHERE appointment_id IS NOT NULL AND notification_type IS NOT NULL DO NOTHING`,
      [process.env.WHATSAPP_REMINDER_TEMPLATE_NAME ?? null],
    );
    await client.query(
      `UPDATE waiting_list SET status = 'expired'
       WHERE status = 'contacted' AND offer_expires_at <= now()`,
    );
    await client.query(
      `UPDATE notifications SET status = 'skipped', last_error = 'Waitlist offer expired before delivery.',
         updated_at = now()
       WHERE status = 'queued' AND notification_type LIKE 'waitlist_offer:%'
         AND created_at <= now() - interval '2 hours'`,
    );
    await client.query(
      `DELETE FROM customer_verification_codes
       WHERE created_at < now() - interval '30 days'`,
    );

    const queued = await client.query(
      `SELECT id, recipient_phone, template_name, template_parameters, notification_type
       FROM notifications
       WHERE status = 'queued' AND scheduled_at <= now() AND channel = 'whatsapp'
       ORDER BY scheduled_at, created_at
       LIMIT 5 FOR UPDATE SKIP LOCKED`,
    );
    for (const notification of queued.rows) {
      try {
        const notificationType = notification.notification_type ?? "booking_confirmation";
        const configuredTemplate = notificationType.startsWith("waitlist_offer:")
          ? process.env.WHATSAPP_WAITLIST_TEMPLATE_NAME
          : notificationType === "appointment_reminder"
            ? process.env.WHATSAPP_REMINDER_TEMPLATE_NAME
            : notificationType.startsWith("appointment_")
              ? process.env.WHATSAPP_UPDATE_TEMPLATE_NAME
              : process.env.WHATSAPP_CONFIRMATION_TEMPLATE_NAME;
        const templateName = configuredTemplate ?? notification.template_name;
        if (!notification.recipient_phone || !templateName) {
          throw new Error("WhatsApp recipient or approved template is not configured.");
        }
        const parameters = Array.isArray(notification.template_parameters)
          ? notification.template_parameters.map(String)
          : [];
        const providerReference = await sendWhatsAppTemplate({
          phone: notification.recipient_phone,
          templateName,
          parameters,
        });
        await client.query(
          `UPDATE notifications SET status = 'sent', provider_reference = $2, sent_at = now(),
             attempts = attempts + 1, last_error = NULL, updated_at = now()
           WHERE id = $1`,
          [notification.id, providerReference],
        );
        sent += 1;
      } catch (error) {
        const missingTemplate = !notification.template_name && !(
          (notification.notification_type ?? "booking_confirmation").startsWith("waitlist_offer:")
            ? process.env.WHATSAPP_WAITLIST_TEMPLATE_NAME
            : notification.notification_type === "appointment_reminder"
              ? process.env.WHATSAPP_REMINDER_TEMPLATE_NAME
                : notification.notification_type?.startsWith("appointment_")
                ? process.env.WHATSAPP_UPDATE_TEMPLATE_NAME
                : process.env.WHATSAPP_CONFIRMATION_TEMPLATE_NAME
        );
        await client.query(
          `UPDATE notifications
           SET attempts = CASE WHEN $2 THEN 5 ELSE attempts + 1 END,
               status = CASE WHEN $2 OR attempts >= 4 THEN 'failed' ELSE 'queued' END,
               scheduled_at = CASE WHEN $2 OR attempts >= 4 THEN scheduled_at ELSE now() + interval '10 minutes' END,
               last_error = $3, updated_at = now()
           WHERE id = $1`,
          [
            notification.id,
            missingTemplate,
            error instanceof Error ? error.message.slice(0, 500) : "Unknown notification delivery error.",
          ],
        );
        failed += 1;
      }
    }

    await client.query("COMMIT");
    return NextResponse.json({ sent, failed, processed: queued.rowCount ?? 0 });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Could not process scheduled notifications.", error);
    return NextResponse.json({ error: "Zamanlanmış bildirimler işlenemedi." }, { status: 500 });
  } finally {
    client.release();
  }
}
