import { redirect } from "next/navigation";
import { connection } from "next/server";
import OperationsConsole from "@/components/operations-console";
import { getCurrentUser } from "@/lib/auth";

export const instant = false;

export default async function OperationsPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect("/salon-kontrol");
  if (user.role !== "admin") redirect("/admin");
  return <OperationsConsole />;
}
