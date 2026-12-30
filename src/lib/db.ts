import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function createClient() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
  return new PrismaClient({ adapter });
}

const globalForDb = globalThis as unknown as { __followupDb?: ReturnType<typeof createClient> };

/** Shared Prisma client. One instance per process (survives Next.js dev HMR). */
export const db = globalForDb.__followupDb ?? createClient();
globalForDb.__followupDb = db;

export type Db = typeof db;
/** Client usable inside `db.$transaction(async (tx) => ...)`. */
export type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
