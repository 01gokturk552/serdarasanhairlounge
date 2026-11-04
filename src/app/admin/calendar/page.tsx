import { redirect } from "next/navigation";
import { connection } from "next/server";
import AdminCalendar from "@/components/admin-calendar";
import { getCurrentUser } from "@/lib/auth";

export const instant = false;

export default async function CalendarPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect("/admin/login");
  return <AdminCalendar user={{ name: user.employee_name ?? user.email, role: user.role }} />;
}
