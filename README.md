# Serdar Asan Hair Lounge

Premium Turkish-language barber website and appointment-management platform built with Next.js, TypeScript, and PostgreSQL.

## Platform

- Public salon profile, services, staff, hours, campaigns, published reviews, and online booking.
- Availability and transactional booking validation against business hours, staff schedules/breaks, leave, and overlapping appointments.
- Admin and staff sign-in, role-scoped dashboards, appointment/payment handling, service/team/hour management, and a drag-and-drop calendar.
- Customer self-service portal at `/appointments`: WhatsApp OTP sign-in, appointment lookup/cancellation/rescheduling, verified reviews, and waitlist enrollment.
- Admin operations center at `/admin/operations`: campaigns, review moderation, staff leave, customer CRM, expenses, and monthly analytics/CSV reports.
- WhatsApp Cloud API notifications for opted-in booking confirmations, changes, waitlist offers, and reminders.
- Encrypted PostgreSQL backup command (`npm run db:backup`).

Prices are integer kuruş. Appointment times use `timestamptz`; schedule calculations use the business time zone (`Europe/Istanbul` by default).

## Local setup

1. Create a PostgreSQL database and copy `.env.example` to `.env.local`.
2. Set `DATABASE_URL`, a random `SESSION_SECRET` of at least 32 bytes, `NEXT_PUBLIC_SITE_URL`, and `PRIVACY_NOTICE_VERSION`. Keep `.env.local` private and out of source control.
3. Run all numbered database migrations:

   ```powershell
   npm run db:migrate
   ```

4. Create the first administrator (credentials are entered only in the current terminal):

   ```powershell
   $env:ADMIN_EMAIL = "owner@example.com"
   $env:ADMIN_PASSWORD = "use-a-unique-password-of-at-least-12-characters"
   npm run admin:create
   Remove-Item Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD
   ```

5. Start the app with `npm run dev`, sign in at `/admin/login`, then configure services, staff accounts/schedules, salon hours, and business contact details.
6. Replace/review `/kvkk` with the real data controller's legally approved notice. Set `PRIVACY_NOTICE_READY=true` only after that review; online bookings intentionally remain disabled until this is done.

## WhatsApp Cloud API

Set these server-only values in `.env.local`: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION` (format `v##.#`, using a currently supported version from Meta), plus approved template names for `WHATSAPP_OTP_TEMPLATE_NAME`, `WHATSAPP_CONFIRMATION_TEMPLATE_NAME`, `WHATSAPP_STAFF_BOOKING_TEMPLATE_NAME`, `WHATSAPP_REMINDER_TEMPLATE_NAME`, `WHATSAPP_WAITLIST_TEMPLATE_NAME`, and `WHATSAPP_UPDATE_TEMPLATE_NAME`. The staff booking template body parameters are, in order: customer name, customer phone, service, appointment start, appointment end, price, booking number, and customer note. Use approved Turkish templates whose body parameters match the order used by the app. Never put tokens in `NEXT_PUBLIC_*` variables or source control.

The customer must request an OTP or explicitly opt in to WhatsApp appointment notifications. Meta template approval, the business phone number, token permissions, and provider limits are external prerequisites; messages are never faked as sent.

Add each employee's WhatsApp number under **Admin → İşletme yönetimi → Personel**. Employees without a number cannot be booked online. New bookings queue a WhatsApp message with the appointment details for the assigned employee. The customer reminder is queued for 15 minutes before active appointments and is sent only when the customer opted in.

The notification worker is `POST /api/cron/notifications`, authorized with `Authorization: Bearer <CRON_SECRET>`. Configure the hosting provider's scheduler to call it every minute and store `CRON_SECRET` in that provider's secret settings. The worker sends a bounded batch, records provider references/failures, and expires old waitlist offers. A scheduler and Meta's approved templates are required; HTML/browser code cannot send scheduled messages on its own.

## Encrypted database backups

Install PostgreSQL client tools (`pg_dump`) on the machine that runs backups. Set `BACKUP_DIRECTORY` and a randomly generated 32-byte `BACKUP_ENCRYPTION_KEY` (64 hex characters) in `.env.local`. Keep the encryption key separately in a password manager or secure secret store; losing it makes backups unrecoverable.

Run once to verify the setup:

```powershell
npm run db:backup
```

The script writes an AES-256-GCM encrypted custom-format dump and removes an incomplete output if `pg_dump` fails. Schedule `npm run db:backup` daily in Windows Task Scheduler (set the project directory as “Start in”) or the equivalent host scheduler. Restrict access to the backup directory and periodically test restore procedures in a separate, disposable database.

## Validation

```powershell
npm run lint
npx tsc --noEmit
npm run build
```

No sample staff, prices, hours, reviews, or appointments are seeded. The complete interactive site requires a configured PostgreSQL database; the admin/customer workflows and real WhatsApp delivery cannot be exercised until `.env.local`, migrations, business data, and Meta's approved templates are configured.
