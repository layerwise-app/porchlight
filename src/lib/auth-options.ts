import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin } from 'better-auth/plugins';
import { emailOTP } from 'better-auth/plugins/email-otp';
import * as schema from '~/db/schema';
import type { AuthEmailType } from '~/lib/auth-email';
import type { Db } from '~/server/context';

type Options = {
  db: Db;
  baseURL?: string;
  secret?: string;
  password?: {
    hash?: (password: string) => Promise<string>;
    verify?: (input: { hash: string; password: string }) => Promise<boolean>;
  };
  sendCode(input: {
    email: string;
    otp: string;
    type: AuthEmailType;
  }): Promise<void>;
};

/** Accounts. The app and the tests build theirs from the same options. */
export const createAuth = ({
  db,
  baseURL,
  secret,
  password,
  sendCode
}: Options) =>
  betterAuth({
    baseURL,
    secret,
    advanced: {
      // Addresses are never stored. Limits use keyed hashes instead.
      ipAddress: { disableIpTracking: true },
      defaultCookieAttributes: {
        sameSite: 'none',
        secure: true,
        partitioned: true
      }
    },
    // Limits are counted in the database, in src/server/guard.ts.
    rateLimit: { enabled: false },
    session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
    database: drizzleAdapter(db, { provider: 'sqlite', schema }),
    databaseHooks: {
      session: {
        create: {
          before: async (session) => ({ data: { ...session, userAgent: null } })
        }
      }
    },
    emailAndPassword: {
      enabled: true,
      revokeSessionsOnPasswordReset: true,
      password
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        allowedAttempts: 3,
        disableSignUp: true,
        storeOTP: 'hashed',
        sendVerificationOnSignUp: true,
        async sendVerificationOTP({ email, otp, type }) {
          await sendCode({
            email,
            otp,
            type: type === 'change-email' ? 'email-verification' : type
          });
        }
      }),
      admin()
    ]
  });

export type Auth = ReturnType<typeof createAuth>;
