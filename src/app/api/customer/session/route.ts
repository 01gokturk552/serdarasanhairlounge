import { randomInt, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { clearCustomerSession, getCustomerPhone, hashCustomerCode, setCustomerSession } from "@/lib/customer-session";
import { normalizePhone } from "@/lib/phone";
import { getPool } from "@/lib/db";
import { getWhatsAppTemplate, sendWhatsAppTemplate } from "@/lib/whatsapp";

const requestSchema = z.object({
  action: z.literal("request-code"),
  phone: z.string().trim().min(7).max(32),
});
const verifySchema = z.object({
  action: z.literal("verify-code"),
  phone: z.string().trim().min(7).max(32),
  code: z.string().regex(/^\d{6}$/),
});

export async function GET() {
  const phone = await getCustomerPhone();
  return NextResponse.json({ authenticated: Boolean(phone) });
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("action" in body)) {
    return NextResponse.json({ error: "İstek bilgisi geçersiz." }, { status: 400 });
  }

  if (body.action === "request-code") {
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Telefon numarasını kontrol edin." }, { status: 400 });
    const phone = normalizePhone(parsed.data.phone);
    if (!phone) return NextResponse.json({ error: "Geçerli bir telefon numarası girin." }, { status: 400 });
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
    }

    try {
      const pool = getPool();
      const recent = await pool.query(
        `SELECT count(*)::int AS count FROM customer_verification_codes
         WHERE phone = $1 AND created_at > now() - interval '1 hour'`,
        [phone],
      );
      if (recent.rows[0].count >= 3) {
        return NextResponse.json({ error: "Çok fazla kod istendi. Bir saat sonra tekrar deneyin." }, { status: 429 });
      }

      const code = String(randomInt(100000, 1_000_000));
      const result = await pool.query(
        `INSERT INTO customer_verification_codes (phone, code_hash, purpose, expires_at)
         VALUES ($1, $2, 'customer_access', now() + interval '10 minutes')
         RETURNING id`,
        [phone, hashCustomerCode(phone, code)],
      );
      try {
        await sendWhatsAppTemplate({
          phone,
          templateName: getWhatsAppTemplate("WHATSAPP_OTP_TEMPLATE_NAME"),
          parameters: [code, "10"],
        });
      } catch (error) {
        await pool.query(
          "UPDATE customer_verification_codes SET consumed_at = now() WHERE id = $1",
          [result.rows[0].id],
        );
        console.error("Could not send customer verification message.", error);
        return NextResponse.json({ error: "WhatsApp doğrulama mesajı gönderilemedi. Sağlayıcı ayarlarını kontrol edin." }, { status: 503 });
      }
      return NextResponse.json({ success: true, expiresInSeconds: 600 });
    } catch (error) {
      console.error("Could not request customer verification code.", error);
      return NextResponse.json({ error: "Doğrulama kodu istenemedi." }, { status: 500 });
    }
  }

  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Doğrulama kodunu kontrol edin." }, { status: 400 });
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return NextResponse.json({ error: "Telefon numarasını kontrol edin." }, { status: 400 });
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Randevu altyapısı henüz yapılandırılmadı." }, { status: 503 });
  }

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT id, code_hash, attempts
       FROM customer_verification_codes
       WHERE phone = $1 AND purpose = 'customer_access'
         AND consumed_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [phone],
    );
    const challenge = result.rows[0];
    if (!challenge || challenge.attempts >= 5) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Kod geçersiz veya süresi dolmuş. Yeni kod isteyin." }, { status: 400 });
    }
    const expected = Buffer.from(challenge.code_hash, "hex");
    const actual = Buffer.from(hashCustomerCode(phone, parsed.data.code), "hex");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      await client.query(
        `UPDATE customer_verification_codes SET attempts = attempts + 1,
         consumed_at = CASE WHEN attempts >= 4 THEN now() ELSE consumed_at END WHERE id = $1`,
        [challenge.id],
      );
      await client.query("COMMIT");
      return NextResponse.json({ error: "Kod hatalı. Tekrar deneyin." }, { status: 400 });
    }
    await client.query("UPDATE customer_verification_codes SET consumed_at = now() WHERE id = $1", [challenge.id]);
    await client.query("COMMIT");
    await setCustomerSession(phone);
    return NextResponse.json({ success: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Could not verify customer code.", error);
    return NextResponse.json({ error: "Telefon doğrulanamadı." }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE() {
  await clearCustomerSession();
  return NextResponse.json({ success: true });
}
