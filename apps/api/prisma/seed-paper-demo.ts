import { Platform, Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const DEFAULT_OWNER_EMAIL = process.env.PAPER_ACCOUNT_OWNER_EMAIL?.trim() || 'admin@gmail.com';
const ACCOUNT_NUMBER = process.env.PAPER_ACCOUNT_NUMBER?.trim() || 'PAPER-BOT-XAU-001';
const ACCOUNT_NAME = process.env.PAPER_ACCOUNT_NAME?.trim() || 'Bot XAU/USD Paper Demo';
const INITIAL_BALANCE = process.env.PAPER_INITIAL_BALANCE?.trim() || '10000.00';
const PUBLIC_SLUG = (process.env.PAPER_PUBLIC_SLUG?.trim() || 'bot-xau-demo').toLowerCase();

async function main() {
  let owner = await prisma.user.findUnique({ where: { email: DEFAULT_OWNER_EMAIL } });
  if (!owner) {
    owner = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
  }
  if (!owner) {
    owner = await prisma.user.create({
      data: {
        email: DEFAULT_OWNER_EMAIL,
        name: 'Admin',
        displayTimezone: 'Asia/Ho_Chi_Minh',
      },
    });
  }

  const account = await prisma.tradingAccount.upsert({
    where: {
      userId_platform_accountNumber: {
        userId: owner.id,
        platform: Platform.MT5,
        accountNumber: ACCOUNT_NUMBER,
      },
    },
    update: {
      isSystemDemo: true,
      isPublicReadOnly: true,
      publicSlug: PUBLIC_SLUG,
    },
    create: {
      userId: owner.id,
      name: ACCOUNT_NAME,
      broker: 'Telegram Alert Bot (Paper)',
      platform: Platform.MT5,
      accountNumber: ACCOUNT_NUMBER,
      currency: 'USD',
      initialBalance: new Prisma.Decimal(INITIAL_BALANCE),
      currentBalance: null,
      currentEquity: null,
      brokerTimezone: 'Asia/Ho_Chi_Minh',
      displayTimezone: 'Asia/Ho_Chi_Minh',
      isSystemDemo: true,
      isPublicReadOnly: true,
      publicSlug: PUBLIC_SLUG,
    },
  });

  console.log('Paper Demo seed completed (idempotent):', {
    accountId: account.id,
    ownerEmail: owner.email,
    name: account.name,
    accountNumber: account.accountNumber,
    initialBalance: account.initialBalance.toFixed(2),
    isSystemDemo: account.isSystemDemo,
    isPublicReadOnly: account.isPublicReadOnly,
    publicSlug: account.publicSlug,
  });
}

main()
  .catch((err) => {
    console.error('Paper Demo seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
