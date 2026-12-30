import { execSync } from "node:child_process";
import { config as loadEnv } from "dotenv";

/** Apply pending migrations to the test database once per `vitest` run (non-destructive). */
export default function setup() {
  loadEnv({ path: ".env.test", override: false, quiet: true });
  const url = process.env.DATABASE_URL ?? "";
  const dbName = new URL(url).pathname.slice(1);
  if (!/_test(_|$)/.test(dbName)) {
    throw new Error(`Refusing to run tests against non-test database "${dbName}" (name must contain _test)`);
  }
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url } });
}
