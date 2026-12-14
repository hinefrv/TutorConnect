import { execSync } from "child_process";

export const ADMIN = { email: "admin.browser@test.local", password: "Browser-Test@123456" };

/** Migrates the test database and seeds the demo accounts. */
export default function globalSetup() {
  const env = {
    ...process.env,
    DATABASE_URL: process.env.E2E_DATABASE_URL,
    ADMIN_EMAIL: ADMIN.email,
    ADMIN_PASSWORD: ADMIN.password,
    ADMIN_FULL_NAME: "Browser Admin",
    ADMIN_PHONE: "",
  };
  for (const command of ["npx prisma migrate deploy", "npm run seed:admin", "npm run seed:test-data"]) {
    execSync(command, { cwd: "apps/api", env, stdio: "pipe" });
  }
}
