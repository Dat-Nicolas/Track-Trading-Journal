import type {
  AnalyticsBreakdownsResponse,
  AnalyticsOverview,
  AuthResponseDto,
  AuthUserDto,
  CalendarDaySummary,
  EquityCurveResponse,
  Platform,
  SyncStatus,
  TradeDirection,
  TradeSource,
} from '@trackdailytrade/shared';

export type { AuthResponseDto, AuthUserDto };

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ?? 'http://localhost:3005/api';

const AUTH_TOKEN_KEY = 'tdt_auth_token';

export const authToken = {
  get: (): string | undefined => {
    try {
      return localStorage.getItem(AUTH_TOKEN_KEY) ?? undefined;
    } catch {
      return undefined;
    }
  },
  set: (token: string) => {
    try {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
    } catch {
      // ignore storage errors
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {
      // ignore storage errors
    }
  },
};

export interface AccountDto {
  id: string;
  name: string;
  broker: string | null;
  platform: Platform;
  accountNumber: string;
  currency: string;
  initialBalance: string;
  currentBalance: string;
  currentEquity: string;
  brokerTimezone: string;
  displayTimezone: string;
  tradeCount: number;
  netPnl: string;
  createdAt: string;
  updatedAt: string;
}

export interface TagDto {
  id: string;
  name: string;
  color: string;
  tradeCount?: number;
  createdAt?: string;
}

export interface TradeDto {
  id: string;
  accountId: string;
  accountName: string;
  accountCurrency: string;
  platform: Platform;
  externalId: string;
  symbol: string;
  direction: TradeDirection;
  volume: string;
  openTime: string;
  closeTime: string;
  holdingSeconds: number;
  openPrice: string;
  closePrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
  initialStopLoss: string | null;
  initialRiskAmount: string | null;
  rMultiple: string | null;
  isManualRisk: boolean;
  grossPnl: string;
  commission: string;
  swap: string;
  netPnl: string;
  note: string | null;
  preTradePlan: string | null;
  postTradeReview: string | null;
  screenshotUrl: string | null;
  source: TradeSource;
  tags: TagDto[];
  createdAt: string;
  updatedAt: string;
}

export interface TradesListResponse {
  items: TradeDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface SyncLogDto {
  id: string;
  accountId: string;
  source: TradeSource;
  status: SyncStatus;
  fileName: string | null;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorMessage: string | null;
  createdAt: string;
  account?: {
    id: string;
    name: string;
    accountNumber: string;
    platform: Platform;
  };
}

export interface ImportResultDto {
  dryRun: boolean;
  accountId: string;
  source: TradeSource;
  status: SyncStatus;
  totalParsed: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  warnings: string[];
  syncLogId?: string;
  preview?: Array<{
    externalId: string;
    symbol: string;
    direction: string;
    volume: string;
    openTime: string;
    closeTime: string;
    openPrice: string;
    closePrice: string;
    netPnl: string;
    action: 'INSERT' | 'UPDATE';
  }>;
}

export interface GlobalFilterParams {
  accountId?: string;
  from?: string;
  to?: string;
  symbol?: string;
  direction?: TradeDirection;
  tagIds?: string[];
  timezone?: string;
}

function buildQuery(params: Record<string, string | number | string[] | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length > 0) qs.set(k, v.join(','));
    } else {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const bearer = authToken.get();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.message === 'string') {
        message = errBody.message;
      } else if (Array.isArray(errBody?.message)) {
        message = errBody.message.join(', ');
      }
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export class PublicApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'PublicApiError';
  }
}

async function publicApiFetch<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'default',
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.message === 'string') {
        message = errBody.message;
      } else if (Array.isArray(errBody?.message)) {
        message = errBody.message.join(', ');
      }
    } catch {
      // keep default message
    }
    throw new PublicApiError(message, res.status);
  }

  return res.json() as Promise<T>;
}

export interface PublicTrackRecordAccountDto {
  name: string;
  publicSlug: string;
  broker: string | null;
  platform: Platform;
  currency: string;
  initialBalance: string;
  displayTimezone: string;
  isSystemDemo: true;
  isPublicReadOnly: true;
}

export interface PublicEquityCurvePointDto {
  timestamp: string;
  unixTime: number;
  netPnl: string;
  cumulativePnl: string;
  equity: string;
  drawdownUsd: string;
  drawdownPct: number;
}

export interface PublicTrackRecordOverviewDto {
  account: PublicTrackRecordAccountDto;
  overview: AnalyticsOverview;
  equityCurve: {
    startingEquity: string;
    points: PublicEquityCurvePointDto[];
  };
}

export interface PublicTrackRecordTradeDto {
  symbol: string;
  direction: TradeDirection;
  volume: string;
  openTime: string;
  closeTime: string;
  holdingSeconds: number;
  openPrice: string;
  closePrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
  rMultiple: string | null;
  grossPnl: string;
  commission: string;
  swap: string;
  netPnl: string;
  source: TradeSource;
  accountCurrency: string;
}

export interface PublicTrackRecordTradesResponse {
  items: PublicTrackRecordTradeDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface SoloPositionDto {
  id: string;
  side: TradeDirection;
  lots: string;
  entryPrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
  openTime: string;
  exitPrice: string | null;
  closeTime: string | null;
  closeReason: string | null;
  netPnl: string;
}

export type SoloMode = 'FFA' | 'TEAM';

export interface SoloTeamSummaryDto {
  team: 1 | 2;
  name: string;
  netPnl: string;
  roiPct: number;
  equity: string;
  memberCount: number;
}

export interface SoloParticipantDto {
  id: string;
  displayName: string;
  role: 'HOST' | 'GUEST';
  team: number | null;
  netPnl: string;
  roiPct: number;
  equity: string;
  floatingPnl: string;
  freeMargin: string;
  tradeCount: number;
  openCount?: number;
  winRate: number;
  maxDrawdownPct: number;
  curve: Array<{ unixTime: number; roiPct: number }>;
  positions: SoloPositionDto[];
}

export interface SoloScoreboardDto {
  code: string;
  title: string | null;
  status: 'WAITING' | 'ACTIVE' | 'COMPLETED';
  mode: SoloMode;
  maxPlayers: number;
  teamSize: number;
  durationMinutes: number;
  startTime: string | null;
  endTime: string | null;
  serverTime: string;
  price: string;
  startingCapital: string;
  stakeAmount: string;
  stakeUnit: string;
  winnerId: string | null;
  winnerTeam: number | null;
  leaderId: string | null;
  leaderTeam: number | null;
  youId: string | null;
  teams: SoloTeamSummaryDto[];
  participants: SoloParticipantDto[];
}

export type SoloChartInterval = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d';

export interface SoloChartCandleDto {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface SoloListItemDto {
  code: string;
  title: string | null;
  status: SoloScoreboardDto['status'];
  mode: SoloMode;
  maxPlayers: number;
  teamSize: number;
  startTime: string | null;
  endTime: string | null;
  startingCapital: string;
  stakeAmount: string;
  stakeUnit: string;
  winnerId: string | null;
  winnerTeam: number | null;
  participants: Array<{
    id: string;
    displayName: string;
    role: 'HOST' | 'GUEST';
    team: number | null;
    finalRoiPct: string | null;
  }>;
}

// Token người chơi lưu trong trình duyệt theo mã phòng (không có đăng nhập).
// ponytail: mất token (xoá dữ liệu trình duyệt) = mất quyền đặt lệnh phòng đó; thêm đăng nhập khi mở ra ngoài bạn bè.
export const soloToken = {
  get: (code: string) => {
    try {
      return localStorage.getItem(`solo:${code}`) ?? undefined;
    } catch {
      return undefined;
    }
  },
  set: (code: string, token: string) => {
    try {
      localStorage.setItem(`solo:${code}`, token);
    } catch {
      // bỏ qua: trình duyệt chặn storage
    }
  },
};

const soloPath = (code: string) => `/solo/${encodeURIComponent(code)}`;
const soloHeaders = (code: string): HeadersInit => {
  const t = soloToken.get(code);
  return t ? { 'x-solo-token': t } : {};
};

export const api = {
  // Authentication
  authRegister: (body: { name: string; email: string; password: string; displayTimezone?: string }) =>
    apiFetch<AuthResponseDto>('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  authLogin: (body: { email: string; password: string }) =>
    apiFetch<AuthResponseDto>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  authLogout: () => apiFetch<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  authMe: () => apiFetch<AuthUserDto>('/auth/me'),
  authUpdateProfile: (body: { name?: string; displayTimezone?: string }) =>
    apiFetch<AuthUserDto>('/auth/me', { method: 'PATCH', body: JSON.stringify(body) }),
  authRotateWebhookKey: () => apiFetch<AuthUserDto>('/auth/rotate-webhook-key', { method: 'POST' }),

  // Solo 1v1 vàng
  getSoloList: () => apiFetch<SoloListItemDto[]>('/solo'),
  getSoloCandles: (interval: SoloChartInterval = '1m', limit = 240) =>
    apiFetch<SoloChartCandleDto[]>(`/solo/candles${buildQuery({ interval, limit })}`),
  createSolo: (body: {
    title?: string;
    hostName: string;
    mode: SoloMode;
    maxPlayers: number;
    teamSize: number;
    durationMinutes: number;
    startingCapital: string;
    stakeAmount: string;
    stakeUnit: string;
  }) => apiFetch<{ code: string; token: string }>('/solo', { method: 'POST', body: JSON.stringify(body) }),
  getSolo: (code: string) => apiFetch<SoloScoreboardDto>(soloPath(code), { headers: soloHeaders(code) }),
  joinSolo: (code: string, body: { displayName: string; team?: 1 | 2 }) =>
    apiFetch<{ code: string; token: string }>(`${soloPath(code)}/join`, { method: 'POST', body: JSON.stringify(body) }),
  startSolo: (code: string) =>
    apiFetch<SoloScoreboardDto>(`${soloPath(code)}/start`, { method: 'POST', headers: soloHeaders(code) }),
  soloOrder: (code: string, body: { side: TradeDirection; lots: string; stopLoss?: string; takeProfit?: string }) =>
    apiFetch<SoloScoreboardDto>(`${soloPath(code)}/orders`, {
      method: 'POST',
      headers: soloHeaders(code),
      body: JSON.stringify(body),
    }),
  soloClose: (code: string, positionId: string) =>
    apiFetch<SoloScoreboardDto>(`${soloPath(code)}/positions/${encodeURIComponent(positionId)}/close`, {
      method: 'POST',
      headers: soloHeaders(code),
    }),
  soloCloseBulk: (code: string, mode: 'ALL' | 'PROFIT' | 'LOSS') =>
    apiFetch<SoloScoreboardDto>(`${soloPath(code)}/positions/close-bulk`, {
      method: 'POST',
      headers: soloHeaders(code),
      body: JSON.stringify({ mode }),
    }),
  cancelSolo: (code: string) =>
    apiFetch<{ deleted: boolean }>(soloPath(code), { method: 'DELETE', headers: soloHeaders(code) }),

  // Accounts
  getAccounts: () => apiFetch<AccountDto[]>('/accounts'),
  createAccount: (body: {
    name: string;
    broker?: string | null;
    platform?: Platform;
    accountNumber: string;
    currency?: string;
    initialBalance?: string;
    brokerTimezone?: string;
    displayTimezone?: string;
  }) => apiFetch<AccountDto>('/accounts', { method: 'POST', body: JSON.stringify(body) }),
  updateAccount: (
    id: string,
    body: Partial<{
      name: string;
      broker: string | null;
      accountNumber: string;
      currency: string;
      initialBalance: string;
      brokerTimezone: string;
      displayTimezone: string;
    }>,
  ) => apiFetch<AccountDto>(`/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAccount: (id: string) =>
    apiFetch<{ deleted: boolean; id: string }>(`/accounts/${id}`, { method: 'DELETE' }),

  getTags: () => apiFetch<TagDto[]>('/tags'),
  createTag: (body: { name: string; color: string }) =>
    apiFetch<TagDto>('/tags', { method: 'POST', body: JSON.stringify(body) }),
  updateTag: (id: string, body: { name?: string; color?: string }) =>
    apiFetch<TagDto>(`/tags/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTag: (id: string) =>
    apiFetch<{ deleted: boolean; id: string }>(`/tags/${id}`, { method: 'DELETE' }),

  getTrades: (params: GlobalFilterParams & { search?: string; page?: number; limit?: number }) =>
    apiFetch<TradesListResponse>(
      `/trades${buildQuery({
        accountId: params.accountId,
        from: params.from,
        to: params.to,
        symbol: params.symbol,
        direction: params.direction,
        tagIds: params.tagIds,
        search: params.search,
        page: params.page,
        limit: params.limit,
      })}`,
    ),
  getSymbols: (accountId?: string) =>
    apiFetch<string[]>(`/trades/symbols${buildQuery({ accountId })}`),
  getTrade: (id: string) => apiFetch<TradeDto>(`/trades/${id}`),
  updateTradeJournal: (
    id: string,
    body: {
      note?: string | null;
      preTradePlan?: string | null;
      postTradeReview?: string | null;
      screenshotUrl?: string | null;
      tagIds?: string[];
      initialStopLoss?: string | null;
      initialRiskAmount?: string | null;
    },
  ) => apiFetch<TradeDto>(`/trades/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTrade: (id: string) =>
    apiFetch<{ deleted: boolean; id: string }>(`/trades/${id}`, { method: 'DELETE' }),

  importMt5Statement: (params: {
    file: File;
    accountId: string;
    brokerTimezone?: string;
    dryRun?: boolean;
  }) => {
    const formData = new FormData();
    formData.append('file', params.file);
    formData.append('accountId', params.accountId);
    if (params.brokerTimezone) formData.append('brokerTimezone', params.brokerTimezone);
    if (params.dryRun !== undefined) formData.append('dryRun', String(params.dryRun));
    return apiFetch<ImportResultDto>('/imports/mt5', {
      method: 'POST',
      body: formData,
    });
  },
  getSyncLogs: (accountId?: string) =>
    apiFetch<SyncLogDto[]>(`/imports/logs${buildQuery({ accountId, limit: 30 })}`),

  getAnalyticsOverview: (params: GlobalFilterParams) =>
    apiFetch<AnalyticsOverview>(
      `/analytics/overview${buildQuery({
        accountId: params.accountId,
        from: params.from,
        to: params.to,
        symbol: params.symbol,
        direction: params.direction,
        tagIds: params.tagIds,
        timezone: params.timezone ?? 'Asia/Ho_Chi_Minh',
      })}`,
    ),
  getEquityCurve: (params: GlobalFilterParams) =>
    apiFetch<EquityCurveResponse>(
      `/analytics/equity-curve${buildQuery({
        accountId: params.accountId,
        from: params.from,
        to: params.to,
        symbol: params.symbol,
        direction: params.direction,
        tagIds: params.tagIds,
        timezone: params.timezone ?? 'Asia/Ho_Chi_Minh',
      })}`,
    ),
  getCalendar: (params: GlobalFilterParams & { month?: string }) =>
    apiFetch<CalendarDaySummary[]>(
      `/analytics/calendar${buildQuery({
        accountId: params.accountId,
        symbol: params.symbol,
        direction: params.direction,
        tagIds: params.tagIds,
        timezone: params.timezone ?? 'Asia/Ho_Chi_Minh',
        month: params.month,
      })}`,
    ),
  getBreakdowns: (params: GlobalFilterParams) =>
    apiFetch<AnalyticsBreakdownsResponse>(
      `/analytics/breakdowns${buildQuery({
        accountId: params.accountId,
        from: params.from,
        to: params.to,
        symbol: params.symbol,
        direction: params.direction,
        tagIds: params.tagIds,
        timezone: params.timezone ?? 'Asia/Ho_Chi_Minh',
      })}`,
    ),

  // Public Read-Only Track Record (no Authorization header)
  getPublicTrackRecordOverview: (slug: string, params?: { timezone?: string }) =>
    publicApiFetch<PublicTrackRecordOverviewDto>(
      `/public/track-record/${encodeURIComponent(slug)}/overview${buildQuery({
        timezone: params?.timezone ?? 'Asia/Ho_Chi_Minh',
      })}`,
    ),
  getPublicTrackRecordCalendar: (slug: string, params?: { month?: string; timezone?: string }) =>
    publicApiFetch<CalendarDaySummary[]>(
      `/public/track-record/${encodeURIComponent(slug)}/calendar${buildQuery({
        month: params?.month,
        timezone: params?.timezone ?? 'Asia/Ho_Chi_Minh',
      })}`,
    ),
  getPublicTrackRecordTrades: (
    slug: string,
    params?: { page?: number; limit?: number; from?: string; to?: string },
  ) =>
    publicApiFetch<PublicTrackRecordTradesResponse>(
      `/public/track-record/${encodeURIComponent(slug)}/trades${buildQuery({
        page: params?.page,
        limit: params?.limit,
        from: params?.from,
        to: params?.to,
      })}`,
    ),
};
