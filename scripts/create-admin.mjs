import nextEnv from "@next/env";
import bcrypt from "bcryptjs";
import pg from "pg";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required.");
}
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error("Set ADMIN_EMAIL to a valid email address.");
}
if (!password || password.length < 12) {
  throw new Error("Set ADMIN_PASSWORD to a password with at least 12 characters.");
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, $2, 'admin')
     ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           role = 'admin',
           employee_id = NULL,
           is_active = true,
           updated_at = now()`,
    [email, passwordHash],
  );
  console.log(`Administrator account ready for ${email}.`);
} finally {
  await pool.end();
}
