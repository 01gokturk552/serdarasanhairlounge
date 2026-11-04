import type { Metadata } from "next";
import { connection } from "next/server";
import CustomerPortal, { type PortalService } from "@/components/customer-portal";
import { getPool } from "@/lib/db";

export const instant = false;
export const metadata: Metadata = {
  title: "Randevularım",
  description: "Serdar Asan Hair Lounge randevularınızı görüntüleyin ve yönetin.",
  robots: { index: false, follow: false },
};

export default async function CustomerAppointmentsPage() {
  await connection();
  let services: PortalService[] = [];
  if (process.env.DATABASE_URL) {
    const result = await getPool().query<PortalService>(
      "SELECT id, name FROM services WHERE is_active = true ORDER BY name",
    );
    services = result.rows;
  }
  return <CustomerPortal services={services} />;
}
