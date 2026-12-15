// Réinitialise / remplit la base : `npm run seed` (dev) ou `node dist/seed/cli.js --reset` (conteneur).
import { PrismaClient } from '@prisma/client';
import '../common/config';
import { seedIfEmpty } from './seed';

const prisma = new PrismaClient();
const force = process.argv.includes('--reset');

seedIfEmpty(prisma, force)
  .then(async () => {
    const [subs, invoices, payments] = await Promise.all([prisma.subscriber.count(), prisma.invoice.count(), prisma.payment.count()]);
    // eslint-disable-next-line no-console
    console.log(`Seed OK : ${subs} abonnés, ${invoices} factures, ${payments} paiements.`);
  })
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
