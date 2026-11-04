import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";

const settingsSchema = z.object({
  name: z.string().trim().min(2).max(120),
  logoUrl: z.string().url().max(2048).nullable(),
  phone: z.string().trim().max(32).nullable(),
  address: z.string().trim().max(500).nullable(),
  mapsUrl: z.string().url().max(2048).nullable(),
  instagramUrl: z.string().url().max(2048).nullable(),
  whatsappPhone: z.string().trim().max(32).nullable(),
  cancellationPolicy: z.string().trim().max(2000),
});

export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "İşletme bilgilerini kontrol edin." }, { status: 400 });

  const input = parsed.data;
  const phoneDigits = (input.whatsappPhone ?? "").replace(/\D/g, "");
  if (input.whatsappPhone && (phoneDigits.length < 10 || phoneDigits.length > 15)) {
    return NextResponse.json({ error: "WhatsApp numarası 10–15 rakam içermeli." }, { status: 400 });
  }

  try {
    await getPool().query(
      `UPDATE business_settings SET
         name = $1, logo_url = $2, phone = $3, address = $4, maps_url = $5,
         instagram_url = $6, whatsapp_phone = $7, cancellation_policy = $8, updated_at = now()
       WHERE id = 1`,
      [
        input.name,
        input.logoUrl,
        input.phone,
        input.address,
        input.mapsUrl,
        input.instagramUrl,
        input.whatsappPhone,
        input.cancellationPolicy,
      ],
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Could not save business settings.", error);
    return NextResponse.json({ error: "İşletme bilgileri kaydedilemedi." }, { status: 500 });
  }
}
