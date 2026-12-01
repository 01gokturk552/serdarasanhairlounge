import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";
import AdminDashboard, { type AdminAppointment, type DashboardStats } from "@/components/admin-dashboard";

export const instant = false;

export default async function AdminPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect("/salon-kontrol");

  const pool = getPool();
  const [statsResult, appointmentsResult] = await Promise.all([
    pool.query<DashboardStats>(
      `SELECT
         count(*) FILTER (
           WHERE (appointments.starts_at AT TIME ZONE settings.timezone)::date =
                 (now() AT TIME ZONE settings.timezone)::date
         )::int AS appointments_today,
         count(*) FILTER (WHERE appointments.status = 'pending')::int AS pending,
         count(*) FILTER (
           WHERE appointments.status = 'confirmed'
             AND (appointments.starts_at AT TIME ZONE settings.timezone)::date =
                 (now() AT TIME ZONE settings.timezone)::date
         )::int AS confirmed_today,
         count(*) FILTER (
           WHERE appointments.status = 'completed'
             AND (appointments.starts_at AT TIME ZONE settings.timezone)::date =
                 (now() AT TIME ZONE settings.timezone)::date
         )::int AS completed_today,
         coalesce(sum(payments.amount_cents) FILTER (
           WHERE (payments.paid_at AT TIME ZONE settings.timezone)::date =
                 (now() AT TIME ZONE settings.timezone)::date
         ), 0)::int AS revenue_today,
         coalesce(sum(payments.amount_cents) FILTER (
           WHERE date_trunc('month', payments.paid_at AT TIME ZONE settings.timezone) =
                 date_trunc('month', now() AT TIME ZONE settings.timezone)
         ), 0)::int AS revenue_month
       FROM appointments
       CROSS JOIN business_settings settings
       LEFT JOIN payments ON payments.appointment_id = appointments.id
       WHERE settings.id = 1
         AND ($1::text = 'admin' OR appointments.employee_id = $2::uuid)`,
      [user.role, user.employee_id],
    ),
    pool.query<AdminAppointment>(
      `SELECT
         appointments.id, appointments.booking_number, appointments.customer_name,
         appointments.starts_at, appointments.status, appointments.service_price_cents,
         employees.full_name AS employee_name, services.name AS service_name,
         payments.amount_cents AS paid_amount_cents, payments.method AS payment_method
       FROM appointments
       JOIN employees ON employees.id = appointments.employee_id
       JOIN services ON services.id = appointments.service_id
       LEFT JOIN payments ON payments.appointment_id = appointments.id
       WHERE ($1::text = 'admin' OR appointments.employee_id = $2::uuid)
         AND appointments.starts_at > now() - interval '30 days'
       ORDER BY appointments.starts_at
       LIMIT 60`,
      [user.role, user.employee_id],
    ),
  ]);

  return (
    <AdminDashboard
      user={{ name: user.employee_name ?? user.email, role: user.role }}
      stats={statsResult.rows[0]}
      appointments={appointmentsResult.rows}
      todayLabel={new Intl.DateTimeFormat("tr-TR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "Europe/Istanbul",
      }).format(new Date())}
    />
  );
}
