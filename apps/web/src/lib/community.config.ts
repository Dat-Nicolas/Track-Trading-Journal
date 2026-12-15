export const COMMUNITY_CONFIG = {
  telegramCommunityUrl:
    process.env.NEXT_PUBLIC_TELE_COMMUNITY_URL || 'https://t.me/OmniTradeComunity',
  paperTrackRecordPath:
    process.env.NEXT_PUBLIC_PAPER_TRACK_RECORD_PATH || '/track-record/bot-xau-demo',
} as const;
