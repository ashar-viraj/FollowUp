import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { username } from "better-auth/plugins";
import { db } from "@/lib/db";
import { USERNAME_RE } from "@/lib/validation";

export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24, // refresh daily
  },
  plugins: [
    username({
      minUsernameLength: 3,
      maxUsernameLength: 20,
      usernameValidator: (u) => USERNAME_RE.test(u.toLowerCase()),
    }),
    nextCookies(), // must be last
  ],
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const u = (user as { username?: string }).username;
          if (!u) throw new APIError("BAD_REQUEST", { message: "Username is required" });
          return { data: { ...user, username: u.toLowerCase() } };
        },
      },
    },
  },
});

export type Auth = typeof auth;
