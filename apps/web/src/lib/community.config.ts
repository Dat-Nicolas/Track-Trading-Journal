export const COMMUNITY_CONFIG = {
  referralCode: '130230761',
  referralUrl:
    process.env.NEXT_PUBLIC_GTC_REF_URL ||
    'https://web.mygtc.app/login/register?ref=130230761',
  qrImagePath: '/gtc-ref-qr.png',
  telegramCommunityUrl:
    process.env.NEXT_PUBLIC_TELE_COMMUNITY_URL || 'https://t.me/REPLACE_COMMUNITY',
  telegramAdminUsername:
    process.env.NEXT_PUBLIC_TELE_ADMIN || 'REPLACE_ADMIN',
  tiktokUrl:
    process.env.NEXT_PUBLIC_TIKTOK_URL || 'https://www.tiktok.com/@REPLACE_TIKTOK',
} as const;

export function getTelegramAdminUrl(message: string): string {
  const username = COMMUNITY_CONFIG.telegramAdminUsername.replace(/^@+/, '');
  return `https://t.me/${username}?text=${encodeURIComponent(message)}`;
}
