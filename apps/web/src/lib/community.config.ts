export const COMMUNITY_CONFIG = {
  referralCode: '130230761',
  referralUrl:
    process.env.NEXT_PUBLIC_GTC_REF_URL ||
    'https://web.mygtc.app/login/register?ref=130230761',
  qrImagePath: '/gtc-ref-qr.png',
  telegramCommunityUrl:
    process.env.NEXT_PUBLIC_TELE_COMMUNITY_URL || 'https://t.me/+0fPakRclS9o3ODhl',
  telegramAdminUsername:
    process.env.NEXT_PUBLIC_TELE_ADMIN || 'MasterQuanh',
  tiktokUrl:
    process.env.NEXT_PUBLIC_TIKTOK_URL || 'https://www.tiktok.com/@REPLACE_TIKTOK',
  paperTrackRecordPath:
    process.env.NEXT_PUBLIC_PAPER_TRACK_RECORD_PATH || '/track-record/bot-xau-demo',
} as const;

export function getTelegramAdminUrl(message: string): string {
  const username = COMMUNITY_CONFIG.telegramAdminUsername.replace(/^@+/, '');
  return `https://t.me/${username}?text=${encodeURIComponent(message)}`;
}
