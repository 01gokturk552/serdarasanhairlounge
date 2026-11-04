import { randomBytes, createCipheriv } from "node:crypto";
import { spawn } from "node:child_process";
import { appendFile, mkdir, unlink } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());
const databaseUrl = process.env.DATABASE_URL;
const outputDirectory = process.env.BACKUP_DIRECTORY;
const encryptionKey = process.env.BACKUP_ENCRYPTION_KEY;

if (!databaseUrl) throw new Error("DATABASE_URL is required.");
if (!outputDirectory) throw new Error("BACKUP_DIRECTORY must point to a protected backup location.");
if (!encryptionKey || !/^[0-9a-fA-F]{64}$/.test(encryptionKey)) {
  throw new Error("BACKUP_ENCRYPTION_KEY must be a randomly generated 32-byte key encoded as 64 hex characters.");
}

const connection = new URL(databaseUrl);
const database = decodeURIComponent(connection.pathname.slice(1));
if (!database || !connection.hostname) throw new Error("DATABASE_URL must contain a database name and host.");
const pgEnv = {
  ...process.env,
  PGHOST: connection.hostname,
  PGPORT: connection.port || "5432",
  PGDATABASE: database,
  PGUSER: decodeURIComponent(connection.username),
  PGPASSWORD: decodeURIComponent(connection.password),
};
const sslMode = connection.searchParams.get("sslmode");
if (sslMode) pgEnv.PGSSLMODE = sslMode;

const destination = resolve(outputDirectory);
await mkdir(destination, { recursive: true });
const filename = `salon-${new Date().toISOString().replaceAll(":", "-")}.pgdump.enc`;
const filePath = resolve(destination, filename);
const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", Buffer.from(encryptionKey, "hex"), iv);
const output = createWriteStream(filePath, { flags: "wx" });
const header = Buffer.concat([Buffer.from("SALONDB1"), iv]);
output.write(header);

const child = spawn("pg_dump", ["--format=custom", "--no-owner", "--no-acl"], {
  env: pgEnv,
  stdio: ["ignore", "pipe", "pipe"],
});
let stderr = "";
child.stderr.setEncoding("utf8");
child.stderr.on("data", (chunk) => { stderr += chunk; });
const exitCode = new Promise((resolveExit, rejectExit) => {
  child.once("error", rejectExit);
  child.once("close", resolveExit);
});

try {
  await pipeline(child.stdout, cipher, output);
  const code = await exitCode;
  if (code !== 0) throw new Error(`pg_dump failed with exit code ${code}: ${stderr.trim()}`);
  await appendFile(filePath, cipher.getAuthTag());
  console.log(`Encrypted PostgreSQL backup written: ${filePath}`);
} catch (error) {
  child.kill();
  await unlink(filePath).catch(() => {});
  throw error;
}
