import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { jwtVerify, SignJWT } from "jose";
import { getPool } from "@/lib/db";

const COOKIE_NAME = "salon_session";
const SESSION_SECONDS = 60 * 60 * 8;

export type CurrentUser = {
  id: string;
  email: string;
  role: "admin" | "staff";
  employee_id: string | null;
  employee_name: string | null;
};

function getSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 bytes.");
  }
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(userId: string) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(getSecret());
}

export async function setSessionCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}

export function hashLoginIdentifier(email: string) {
  return createHmac("sha256", getSecret()).update(email).digest("hex");
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  if (!process.env.DATABASE_URL) return null;

  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  let userId: string;
  try {
    const { payload } = await jwtVerify(token, getSecret(), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string") return null;
    userId = payload.sub;
  } catch {
    return null;
  }

  const result = await getPool().query<CurrentUser>(
    `SELECT users.id, users.email, users.role, users.employee_id, employees.full_name AS employee_name
     FROM users
     LEFT JOIN employees ON employees.id = users.employee_id
     WHERE users.id = $1 AND users.is_active = true`,
    [userId],
  );
  return result.rows[0] ?? null;
}

export function hasRole(user: CurrentUser | null, role: CurrentUser["role"]) {
  return user?.role === "admin" || user?.role === role;
}
