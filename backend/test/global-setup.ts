import { execSync } from 'child_process';

/** Applique les migrations Prisma sur la base de test (ren_test) avant la première suite. */
export default async function globalSetup() {
  await import('./setup-env');
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: process.env, cwd: process.cwd() });
}
