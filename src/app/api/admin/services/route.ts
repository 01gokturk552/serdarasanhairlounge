import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";

const serviceFields = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).default(""),
  priceCents: z.number().int().min(0).max(100_000_000),
  durationMinutes: z.number().int().min(5).max(480),
  imageUrl: z.string().url().max(2048).nullable().optional(),
});
const updateSchema = serviceFields.extend({ serviceId: z.string().uuid(), isActive: z.boolean().optional() });

async function adminOnly() {
  const user = await getCurrentUser();
  return user?.role === "admin" ? user : null;
}

export async function GET() {
  const user = await adminOnly();
  if (!user) return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  try {
    const result = await getPool().query(
      `SELECT id, name, description, price_cents, duration_minutes, image_url, is_active
       FROM services ORDER BY name`,
    );
    return NextResponse.json({ services: result.rows });
  } catch (error) {
    console.error("Could not load service management data.", error);
    return NextResponse.json({ error: "Hizmet listesi yüklenemedi." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await adminOnly();
  if (!user) return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const parsed = serviceFields.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Hizmet bilgilerini kontrol edin." }, { status: 400 });
  try {
    const { name, description, priceCents, durationMinutes, imageUrl } = parsed.data;
    const result = await getPool().query(
      `INSERT INTO services (name, description, price_cents, duration_minutes, image_url)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, description, price_cents, duration_minutes, image_url, is_active`,
      [name, description, priceCents, durationMinutes, imageUrl ?? null],
    );
    return NextResponse.json({ service: result.rows[0] }, { status: 201 });
  } catch (error) {
    console.error("Could not create service.", error);
    return NextResponse.json({ error: "Hizmet oluşturulamadı." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const user = await adminOnly();
  if (!user) return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Hizmet bilgilerini kontrol edin." }, { status: 400 });
  try {
    const { serviceId, name, description, priceCents, durationMinutes, imageUrl, isActive } = parsed.data;
    const result = await getPool().query(
      `UPDATE services SET
         name = $2, description = $3, price_cents = $4, duration_minutes = $5,
         image_url = $6, is_active = coalesce($7, is_active), updated_at = now()
       WHERE id = $1
       RETURNING id, name, description, price_cents, duration_minutes, image_url, is_active`,
      [serviceId, name, description, priceCents, durationMinutes, imageUrl ?? null, isActive ?? null],
    );
    if (!result.rowCount) return NextResponse.json({ error: "Hizmet bulunamadı." }, { status: 404 });
    return NextResponse.json({ service: result.rows[0] });
  } catch (error) {
    console.error("Could not update service.", error);
    return NextResponse.json({ error: "Hizmet güncellenemedi." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = await adminOnly();
  if (!user) return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const parsed = z.object({ serviceId: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Hizmet bilgisi geçersiz." }, { status: 400 });
  try {
    const result = await getPool().query(
      "UPDATE services SET is_active = false, updated_at = now() WHERE id = $1 RETURNING id",
      [parsed.data.serviceId],
    );
    if (!result.rowCount) return NextResponse.json({ error: "Hizmet bulunamadı." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Could not deactivate service.", error);
    return NextResponse.json({ error: "Hizmet devre dışı bırakılamadı." }, { status: 500 });
  }
}
