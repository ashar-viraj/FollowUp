// Create the e2e database if needed, apply migrations, and clear all data.
// Runs before the e2e web server starts (see playwright.config.ts).
import { execSync } from "node:child_process";
import pg from "pg";

const url = process.env.DATABASE_URL ?? "";
const dbName = new URL(url).pathname.slice(1);
if (!/_test(_|$)/.test(dbName)) throw new Error(`Refusing to use non-test database "${dbName}"`);

const admin = new URL(url);
admin.pathname = "/postgres";
const c = new pg.Client({ connectionString: admin.toString() });
await c.connect();
const exists = await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
if (exists.rowCount === 0) await c.query(`CREATE DATABASE "${dbName}"`);
await c.end();

execSync("npx prisma migrate deploy", { stdio: "inherit", env: process.env });

const db = new pg.Client({ connectionString: url });
await db.connect();
const { rows } = await db.query(
  "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'",
);
if (rows.length) {
  await db.query(`TRUNCATE TABLE ${rows.map((r) => `"public"."${r.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}
await db.end();
console.log(`[e2e] database ${dbName} ready`);
