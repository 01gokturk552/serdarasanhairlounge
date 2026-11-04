import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";

export async function GET() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }

  try {
    const result = await getPool().query(
      `SELECT id, name, description, price_cents, duration_minutes, image_url
       FROM services
       WHERE is_active = true
       ORDER BY name`,
    );
    return NextResponse.json({ services: result.rows });
  } catch (error) {
    console.error("Could not load active services.", error);
    return NextResponse.json({ error: "Hizmetler şu anda yüklenemiyor." }, { status: 500 });
  }
}
