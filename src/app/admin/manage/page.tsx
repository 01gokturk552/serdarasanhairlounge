import { redirect } from "next/navigation";
import { connection } from "next/server";
import ManagementConsole, {
  type ManagedBusiness,
  type ManagedEmployee,
  type ManagedService,
  type ManagedHours,
} from "@/components/management-console";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";

export const instant = false;

export default async function ManagementPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect("/salon-kontrol");
  if (user.role !== "admin") redirect("/admin");

  const pool = getPool();
  const [services, employees, hours, businessResult] = await Promise.all([
    pool.query<ManagedService>(
      `SELECT id, name, description, price_cents, duration_minutes, image_url, is_active
       FROM services ORDER BY name`,
    ),
    pool.query<ManagedEmployee>(
      `SELECT employees.id, employees.full_name, employees.specialties, employees.photo_url,
              employees.is_active, employees.whatsapp_phone AS phone, users.email
       FROM employees LEFT JOIN users ON users.employee_id = employees.id
       ORDER BY employees.full_name`,
    ),
    pool.query<ManagedHours>(
      `SELECT weekday, is_closed, to_char(open_time, 'HH24:MI') AS open_time,
              to_char(close_time, 'HH24:MI') AS close_time,
              to_char(break_start, 'HH24:MI') AS break_start,
              to_char(break_end, 'HH24:MI') AS break_end
       FROM business_hours ORDER BY weekday`,
    ),
    pool.query<ManagedBusiness>(
      `SELECT name, logo_url, phone, address, maps_url, instagram_url, whatsapp_phone, cancellation_policy
       FROM business_settings WHERE id = 1`,
    ),
  ]);
  const hoursByDay = new Map(hours.rows.map((day) => [day.weekday, day]));
  const fullWeek = Array.from({ length: 7 }, (_, weekday) => hoursByDay.get(weekday) ?? {
    weekday,
    is_closed: true,
    open_time: null,
    close_time: null,
    break_start: null,
    break_end: null,
  });

  const business = businessResult.rows[0];
  if (!business) throw new Error("Business settings row is missing; re-run the database migration.");
  return <ManagementConsole services={services.rows} employees={employees.rows} hours={fullWeek} business={business} />;
}
