import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { clearSessionCookie, createSessionToken, hashLoginIdentifier, setSessionCookie } from "@/lib/auth";
import { getPool } from "@/lib/db";

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
});
const dummyPasswordHash = bcrypt.hash("unavailable-user-password", 12);

export async function POST(request: Request) {
  if (!process.env.DATABASE_URL || !process.env.SESSION_SECRET || Buffer.byteLength(process.env.SESSION_SECRET) < 32) {
    return NextResponse.json({ error: "Panel giriş ayarları tamamlanmamış." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçerli bir istek gönderin." }, { status: 400 });
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "E-posta veya şifre hatalı." }, { status: 400 });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const pool = getPool();
  try {
    const identifier = hashLoginIdentifier(email);
    const client = await pool.connect();
    let transactionStarted = false;
    try {
      await client.query("BEGIN");
      transactionStarted = true;
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [identifier]);
      await client.query("DELETE FROM auth_login_attempts WHERE attempted_at < now() - interval '20 minutes'");
      const attempts = await client.query(
        `SELECT count(*)::int AS count
         FROM auth_login_attempts
         WHERE identifier_hash = $1 AND attempted_at > now() - interval '15 minutes'`,
        [identifier],
      );
      if (attempts.rows[0].count >= 8) {
        await client.query("COMMIT");
        transactionStarted = false;
        return NextResponse.json({ error: "Çok fazla başarısız deneme. 15 dakika sonra tekrar deneyin." }, { status: 429 });
      }

      const result = await client.query(
        "SELECT id, email, password_hash, is_active FROM users WHERE lower(email) = $1 AND role IN ('admin', 'staff')",
        [email],
      );
      const user = result.rows[0];
      const passwordMatches = await bcrypt.compare(
        parsed.data.password,
        user?.password_hash ?? await dummyPasswordHash,
      );

      if (!user || !user.is_active || !passwordMatches) {
        await client.query("INSERT INTO auth_login_attempts (identifier_hash) VALUES ($1)", [identifier]);
        await client.query("COMMIT");
        transactionStarted = false;
        return NextResponse.json({ error: "E-posta veya şifre hatalı." }, { status: 401 });
      }

      await client.query("DELETE FROM auth_login_attempts WHERE identifier_hash = $1", [identifier]);
      await client.query("COMMIT");
      transactionStarted = false;
      const token = await createSessionToken(user.id);
      await setSessionCookie(token);
      return NextResponse.json({ user: { email: user.email } });
    } catch (error) {
      if (transactionStarted) await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Could not authenticate admin user.", error);
    return NextResponse.json({ error: "Giriş şu anda tamamlanamıyor." }, { status: 500 });
  }
}

export async function DELETE() {
  await clearSessionCookie();
  return NextResponse.json({ success: true });
}
