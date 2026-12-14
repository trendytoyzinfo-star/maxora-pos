// Read-only check: lists accounts that share an email (ignoring capital letters) or a phone number.
// Run from apps/backend:   node scripts/check-duplicate-accounts.mjs
// It never changes anything. Send the output to whoever is fixing the data.
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

if (!process.env.DATABASE_URL) {
  for (const f of ['.env', path.join('..', '..', '.env')]) {
    if (!fs.existsSync(f)) continue;
    const m = /^\s*DATABASE_URL\s*=\s*"?([^"\r\n]+)"?\s*$/m.exec(fs.readFileSync(f, 'utf8'));
    if (m) { process.env.DATABASE_URL = m[1]; break; }
  }
}
if (!process.env.DATABASE_URL) {
  console.log('STOP: DATABASE_URL not found. Run this from apps/backend (where .env is).');
  process.exit(1);
}

const prisma = new PrismaClient();
const rows = async (sql) => prisma.$queryRawUnsafe(sql);
try {
  const byEmail = await rows(`
    SELECT LOWER(TRIM(u.email)) AS key, u.id, u.name, u.email, u."isActive", r.name AS restaurant, ro.name AS role
    FROM users u JOIN restaurants r ON r.id = u."restaurantId" JOIN roles ro ON ro.id = u."roleId"
    WHERE u.email IS NOT NULL AND TRIM(u.email) <> ''
      AND LOWER(TRIM(u.email)) IN (
        SELECT LOWER(TRIM(email)) FROM users WHERE email IS NOT NULL AND TRIM(email) <> ''
        GROUP BY 1 HAVING COUNT(*) > 1)
    ORDER BY key, u."createdAt"`);
  const byPhone = await rows(`
    SELECT RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) AS key, u.id, u.name, u.phone, u."isActive", r.name AS restaurant, ro.name AS role
    FROM users u JOIN restaurants r ON r.id = u."restaurantId" JOIN roles ro ON ro.id = u."roleId"
    WHERE u.phone IS NOT NULL AND LENGTH(REGEXP_REPLACE(u.phone, '\\D', '', 'g')) >= 6
      AND RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) IN (
        SELECT RIGHT(REGEXP_REPLACE(phone, '\\D', '', 'g'), 10) FROM users
        WHERE phone IS NOT NULL AND LENGTH(REGEXP_REPLACE(phone, '\\D', '', 'g')) >= 6
        GROUP BY 1 HAVING COUNT(*) > 1)
    ORDER BY key, u."createdAt"`);
  const show = (title, list, col) => {
    const groups = new Map();
    for (const r of list) groups.set(r.key, [...(groups.get(r.key) ?? []), r]);
    console.log(`\n${title}: ${groups.size} shared value(s), ${list.length} account(s)`);
    for (const [key, users] of groups) {
      console.log(`  ${key}`);
      for (const u of users) console.log(`    - ${u.name} | ${u.restaurant} | ${u.role} | ${u.isActive ? 'active' : 'switched off'} | ${u[col]} | id ${u.id}`);
    }
  };
  show('Same email', byEmail, 'email');
  show('Same phone number', byPhone, 'phone');
  console.log(byEmail.length || byPhone.length
    ? '\nThese accounts still work. New or changed accounts can no longer reuse an email or phone. Nothing was changed.'
    : '\nNo duplicates found. Nothing was changed.');
} finally {
  await prisma.$disconnect();
}
