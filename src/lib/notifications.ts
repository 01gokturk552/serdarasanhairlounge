import type { PoolClient } from "pg";

export async function queueWaitlistOffers(client: PoolClient, appointmentId: string) {
  const appointmentResult = await client.query(
    `SELECT appointments.starts_at, appointments.ends_at, appointments.service_id,
            appointments.employee_id, appointments.booking_number, services.name AS service_name,
            settings.timezone
     FROM appointments JOIN services ON services.id = appointments.service_id
     CROSS JOIN business_settings settings
     WHERE appointments.id = $1 AND settings.id = 1`,
    [appointmentId],
  );
  const appointment = appointmentResult.rows[0];
  if (!appointment) return 0;

  const matches = await client.query(
    `SELECT waiting_list.id AS waitlist_id, waiting_list.customer_id, waiting_list.employee_id,
            customers.phone, customers.first_name, customers.last_name
     FROM waiting_list
     JOIN customers ON customers.id = waiting_list.customer_id
     WHERE waiting_list.status = 'waiting'
       AND waiting_list.service_id = $1
       AND waiting_list.preferred_start <= $2
       AND waiting_list.preferred_end >= $3
       AND (waiting_list.employee_id IS NULL OR waiting_list.employee_id = $4)
     ORDER BY waiting_list.created_at
     LIMIT 10
     FOR UPDATE OF waiting_list SKIP LOCKED`,
    [appointment.service_id, appointment.starts_at, appointment.ends_at, appointment.employee_id],
  );
  const startsAt = new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: appointment.timezone,
  }).format(new Date(appointment.starts_at));
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";

  for (const customer of matches.rows) {
    await client.query(
      `UPDATE waiting_list SET status = 'contacted', offered_at = now(),
         offer_expires_at = now() + interval '2 hours'
       WHERE id = $1`,
      [customer.id],
    );
    await client.query(
      `INSERT INTO notifications (
         appointment_id, channel, status, message, recipient_phone, template_name,
         template_parameters, notification_type
       )
       VALUES ($1, 'whatsapp', 'queued', $2, $3, $4, $5::jsonb, $6)
       ON CONFLICT (appointment_id, notification_type)
         WHERE appointment_id IS NOT NULL AND notification_type IS NOT NULL DO NOTHING`,
      [
        appointmentId,
        `Bekleme listesi için ${appointment.booking_number} randevu aralığı sunuluyor.`,
        customer.phone,
        process.env.WHATSAPP_WAITLIST_TEMPLATE_NAME ?? null,
        JSON.stringify([
          `${customer.first_name} ${customer.last_name}`,
          appointment.service_name,
          startsAt,
          `${baseUrl}/appointments`,
        ]),
        `waitlist_offer:${customer.waitlist_id}`,
      ],
    );
  }
  return matches.rowCount ?? 0;
}

export async function queueAppointmentUpdate(
  client: PoolClient,
  appointmentId: string,
  updateType: "rescheduled" | "cancelled" | "confirmed",
) {
  const result = await client.query(
    `SELECT appointments.booking_number, appointments.starts_at, appointments.whatsapp_consent_at,
            customers.phone, customers.first_name, customers.last_name, services.name AS service_name,
            settings.timezone
     FROM appointments JOIN customers ON customers.id = appointments.customer_id
     JOIN services ON services.id = appointments.service_id
     CROSS JOIN business_settings settings
     WHERE appointments.id = $1 AND settings.id = 1`,
    [appointmentId],
  );
  const appointment = result.rows[0];
  if (!appointment?.whatsapp_consent_at) return false;
  const startsAt = new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: appointment.timezone,
  }).format(new Date(appointment.starts_at));
  const uniqueType = `appointment_${updateType}:${new Date(appointment.starts_at).getTime()}`;
  await client.query(
    `INSERT INTO notifications (
       appointment_id, channel, status, message, recipient_phone, template_name,
       template_parameters, notification_type
     )
     VALUES ($1, 'whatsapp', 'queued', $2, $3, $4, $5::jsonb, $6)
     ON CONFLICT (appointment_id, notification_type)
       WHERE appointment_id IS NOT NULL AND notification_type IS NOT NULL DO NOTHING`,
    [
      appointmentId,
      `Randevu ${appointment.booking_number} ${updateType === "cancelled" ? "iptal edildi" : "güncellendi"}.`,
      appointment.phone,
      process.env.WHATSAPP_UPDATE_TEMPLATE_NAME ?? null,
      JSON.stringify([
        `${appointment.first_name} ${appointment.last_name}`,
        appointment.service_name,
        startsAt,
        appointment.booking_number,
        updateType === "cancelled" ? "İptal edildi" : updateType === "confirmed" ? "Onaylandı" : "Saati değiştirildi",
      ]),
      uniqueType,
    ],
  );
  return true;
}
