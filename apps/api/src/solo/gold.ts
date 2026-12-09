import { ServiceUnavailableException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { EnvHttpProxyAgent, WebSocket as UndiciWebSocket, fetch } from 'undici';

// Tự đi qua proxy nếu máy có HTTP(S)_PROXY (mạng công ty), không có thì gọi thẳng. Tôn trọng NO_PROXY.
const dispatcher = new EnvHttpProxyAgent();

// Nguồn giá chính: Swissquote Public BBO Feed (XAU/USD Spot Forex thật, bám sát MT5, miễn phí không cần API key).
// Nguồn lịch sử nến & fallback cuối tuần (khi Forex đóng cửa): Binance PAXGUSDT bù chênh lệch basisOffset.
const SWISSQUOTE_URL =
  'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD';
const BINANCE = 'https://data-api.binance.vision/api/v3';
const BINANCE_WS =
  'wss://data-stream.binance.vision/stream?streams=paxgusdt@bookTicker/paxgusdt@aggTrade';
const SYMBOL = 'PAXGUSDT';

export const CONTRACT_OZ = 100; // 1 lot XAUUSD = 100 oz, giống MT5
export const LEVERAGE = 100;

export type Side = 'BUY' | 'SELL';

export interface GoldTick {
  price: number;
  bid: number;
  ask: number;
  ts: number;
}

export interface Candle {
  openTime: number;
  high: Decimal;
  low: Decimal;
  close: Decimal;
}

export interface ChartCandle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
}

export const CHART_INTERVALS = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'] as const;
export type ChartInterval = (typeof CHART_INTERVALS)[number];

const INTERVAL_TTL_MS: Record<ChartInterval, number> = {
  '1m': 15_000,
  '5m': 30_000,
  '15m': 45_000,
  '30m': 60_000,
  '1h': 60_000,
  '4h': 120_000,
  '1d': 300_000,
};

let cache: { price: Decimal; at: number } | null = null;
const chartCache = new Map<string, { data: ChartCandle[]; at: number }>();
const chartInFlight = new Map<string, Promise<ChartCandle[]>>();

// ---------- Real-time XAU/USD Spot Hub (Swissquote BBO + Binance PAXG basis fallback) ----------
let latestTick: GoldTick | null = null;
let lastSpotTickAt = 0;
let lastSpotBid: number | null = null;
let lastPaxgBid: number | null = null;
let basisOffset = 0; // spotBid - paxgBid để căn chỉnh nến lịch sử khớp với XAU/USD Spot

let wsConn: InstanceType<typeof UndiciWebSocket> | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let spotPollTimer: ReturnType<typeof setTimeout> | null = null;
let spotPollInFlight = false;
let lastEmitAt = 0;
let lastEmitKey = '';
const tickListeners = new Set<(tick: GoldTick) => void>();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function updateBasisOffset() {
  if (lastSpotBid !== null && lastPaxgBid !== null) {
    basisOffset = round2(lastSpotBid - lastPaxgBid);
  }
}

function emitTick(tick: GoldTick) {
  latestTick = tick;
  cache = { price: new Decimal(tick.price.toFixed(2)), at: tick.ts };

  const key = `${tick.price.toFixed(2)}:${tick.bid.toFixed(2)}:${tick.ask.toFixed(2)}`;
  const now = Date.now();
  if (key === lastEmitKey && now - lastEmitAt < 500) return;
  if (now - lastEmitAt < 80) return;

  lastEmitKey = key;
  lastEmitAt = now;
  for (const fn of tickListeners) {
    try {
      fn(tick);
    } catch {
      // ignore listener errors
    }
  }
}

interface SwissquoteServerEntry {
  spreadProfilePrices?: Array<{
    spreadProfile?: string;
    bid?: number;
    ask?: number;
  }>;
  ts?: number;
}

async function fetchSwissquoteTick(): Promise<GoldTick | null> {
  try {
    const res = await fetch(SWISSQUOTE_URL, {
      dispatcher,
      signal: AbortSignal.timeout(4000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as SwissquoteServerEntry[];
    if (!Array.isArray(payload)) return null;

    // Ưu tiên profile có spread hẹp nhất (elite -> prime -> standard) giống MT5 Raw/Zero
    const profiles = payload.flatMap((entry) => entry.spreadProfilePrices ?? []);
    const chosen =
      profiles.find((p) => p.spreadProfile === 'elite' && p.bid && p.ask) ??
      profiles.find((p) => p.spreadProfile === 'prime' && p.bid && p.ask) ??
      profiles.find((p) => p.bid && p.ask);

    if (!chosen || !chosen.bid || !chosen.ask) return null;
    const bid = round2(Number(chosen.bid));
    const ask = round2(Number(chosen.ask));
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) return null;

    const now = Date.now();
    lastSpotBid = bid;
    lastSpotTickAt = now;
    updateBasisOffset();
    return { price: bid, bid, ask, ts: now };
  } catch {
    return null;
  }
}

function scheduleSpotPoll() {
  if (tickListeners.size === 0 || spotPollTimer) return;
  spotPollTimer = setTimeout(async () => {
    spotPollTimer = null;
    if (tickListeners.size === 0) return;
    if (!spotPollInFlight) {
      spotPollInFlight = true;
      try {
        const tick = await fetchSwissquoteTick();
        if (tick) emitTick(tick);
      } finally {
        spotPollInFlight = false;
      }
    }
    scheduleSpotPoll();
  }, 400);
  spotPollTimer.unref?.();
}

function connectGoldWs() {
  if (wsConn) return;
  try {
    const ws = new UndiciWebSocket(BINANCE_WS, { dispatcher });
    wsConn = ws;

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          stream?: string;
          data?: { b?: string; a?: string; p?: string };
        };
        const d = msg.data;
        if (!d) return;
        const now = Date.now();

        if (msg.stream?.endsWith('@bookTicker') && d.b && d.a) {
          const paxgBid = Number(d.b);
          const paxgAsk = Number(d.a);
          if (Number.isFinite(paxgBid) && Number.isFinite(paxgAsk) && paxgBid > 0 && paxgAsk > 0) {
            lastPaxgBid = paxgBid;
            updateBasisOffset();
            // Chỉ dùng PAXG (+ basisOffset) làm fallback khi Swissquote không có tick mới > 10s (VD: cuối tuần)
            if (now - lastSpotTickAt > 10_000) {
              const bid = round2(paxgBid + basisOffset);
              const ask = round2(paxgAsk + basisOffset);
              emitTick({ price: bid, bid, ask, ts: now });
            }
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    const scheduleReconnect = () => {
      if (wsConn === ws) wsConn = null;
      if (tickListeners.size === 0) return;
      if (wsReconnectTimer) return;
      wsReconnectTimer = setTimeout(() => {
        wsReconnectTimer = null;
        if (tickListeners.size > 0) connectGoldWs();
      }, 1500);
      wsReconnectTimer.unref?.();
    };

    ws.addEventListener('close', scheduleReconnect);
    ws.addEventListener('error', scheduleReconnect);
  } catch {
    wsConn = null;
  }
}

export function subscribeGoldTicks(listener: (tick: GoldTick) => void): () => void {
  tickListeners.add(listener);
  connectGoldWs();
  scheduleSpotPoll();

  if (latestTick) {
    listener(latestTick);
  } else {
    void fetchSwissquoteTick()
      .then(async (spot) => {
        if (spot) {
          emitTick(spot);
          return;
        }
        const p = await getGoldPrice();
        const n = p.toNumber();
        listener({ price: n, bid: n, ask: n, ts: Date.now() });
      })
      .catch(() => undefined);
  }

  return () => {
    tickListeners.delete(listener);
  };
}

async function binance<T>(path: string): Promise<T> {
  try {
    const res = await fetch(`${BINANCE}${path}`, { dispatcher, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as T;
  } catch {
    throw new ServiceUnavailableException('Không lấy được giá vàng, thử lại sau vài giây');
  }
}

async function ensureBasisOffset(): Promise<number> {
  if (lastSpotBid !== null && lastPaxgBid !== null && Date.now() - lastSpotTickAt < 30_000) {
    return basisOffset;
  }
  const [spot, paxg] = await Promise.all([
    fetchSwissquoteTick(),
    binance<{ price: string }>(`/ticker/price?symbol=${SYMBOL}`).catch(() => null),
  ]);
  if (spot) lastSpotBid = spot.bid;
  if (paxg?.price) lastPaxgBid = Number(paxg.price);
  updateBasisOffset();
  return basisOffset;
}

export async function getGoldPrice(): Promise<Decimal> {
  if (latestTick && Date.now() - latestTick.ts < 2_500) {
    return new Decimal(latestTick.price.toFixed(2));
  }
  if (cache && Date.now() - cache.at < 1000) return cache.price;

  const spot = await fetchSwissquoteTick();
  if (spot) {
    latestTick = spot;
    cache = { price: new Decimal(spot.price.toFixed(2)), at: spot.ts };
    return cache.price;
  }

  const { price } = await binance<{ price: string }>(`/ticker/price?symbol=${SYMBOL}`);
  const adjusted = round2(Number(price) + basisOffset);
  cache = { price: new Decimal(adjusted.toFixed(2)), at: Date.now() };
  return cache.price;
}

async function fetchChartCandlesFresh(
  interval: ChartInterval,
  limit: number,
): Promise<ChartCandle[]> {
  const key = `${interval}:${limit}`;
  const existing = chartInFlight.get(key);
  if (existing) return existing;

  const promise = Promise.all([
    ensureBasisOffset(),
    binance<Array<[number, string, string, string, string]>>(
      `/klines?symbol=${SYMBOL}&interval=${interval}&limit=${limit}`,
    ),
  ])
    .then(([offset, rows]) => {
      const data: ChartCandle[] = rows.map((r) => ({
        time: Math.floor(r[0] / 1000),
        open: round2(Number(r[1]) + offset),
        high: round2(Number(r[2]) + offset),
        low: round2(Number(r[3]) + offset),
        close: round2(Number(r[4]) + offset),
      }));
      // Neo nến cuối khớp chính xác với giá Bid XAU/USD Spot hiện tại
      if (data.length > 0 && lastSpotBid !== null) {
        const last = data[data.length - 1];
        last.close = lastSpotBid;
        last.high = Math.max(last.high, lastSpotBid);
        last.low = Math.min(last.low, lastSpotBid);
      }
      chartCache.set(key, { data, at: Date.now() });
      return data;
    })
    .finally(() => {
      chartInFlight.delete(key);
    });

  chartInFlight.set(key, promise);
  return promise;
}

/**
 * Lấy nến vàng cho biểu đồ frontend qua Backend (đi qua proxy nếu có + cache SWR siêu nhanh).
 * Nến lịch sử được bù basisOffset để khớp liền mạch với giá XAU/USD Spot thật từ Swissquote.
 */
export async function getChartCandles(interval: ChartInterval, limit = 240): Promise<ChartCandle[]> {
  const safeLimit = Math.min(Math.max(Math.floor(limit) || 240, 50), 500);
  const key = `${interval}:${safeLimit}`;
  const cached = chartCache.get(key);
  const ttl = INTERVAL_TTL_MS[interval];

  if (cached) {
    if (Date.now() - cached.at > ttl) {
      void fetchChartCandlesFresh(interval, safeLimit).catch(() => undefined);
    }
    return cached.data;
  }

  return fetchChartCandlesFresh(interval, safeLimit);
}

/** Nến 1 phút trong [fromMs, toMs], tự phân trang 1000 nến/lần (đã bù basisOffset khớp giá XAU/USD Spot). */
export async function getCandles(fromMs: number, toMs: number): Promise<Candle[]> {
  const offset = await ensureBasisOffset();
  const out: Candle[] = [];
  let start = fromMs;
  while (start <= toMs) {
    const rows = await binance<Array<[number, string, string, string, string]>>(
      `/klines?symbol=${SYMBOL}&interval=1m&startTime=${start}&endTime=${toMs}&limit=1000`,
    );
    for (const r of rows) {
      out.push({
        openTime: r[0],
        high: new Decimal(round2(Number(r[2]) + offset).toFixed(2)),
        low: new Decimal(round2(Number(r[3]) + offset).toFixed(2)),
        close: new Decimal(round2(Number(r[4]) + offset).toFixed(2)),
      });
    }
    if (rows.length < 1000) break;
    start = rows[rows.length - 1][0] + 60_000;
  }
  return out;
}

export function positionPnl(
  side: Side,
  lots: Decimal.Value,
  entry: Decimal.Value,
  exit: Decimal.Value,
): Decimal {
  const diff = new Decimal(exit).minus(entry);
  return (side === 'BUY' ? diff : diff.neg()).mul(lots).mul(CONTRACT_OZ).toDecimalPlaces(2);
}

export function marginFor(lots: Decimal.Value, price: Decimal.Value): Decimal {
  return new Decimal(lots).mul(price).mul(CONTRACT_OZ).div(LEVERAGE);
}

export interface TriggerCheck {
  side: Side;
  stopLoss: Decimal | null;
  takeProfit: Decimal | null;
}

/** Giá có chạm SL/TP không? Cùng 1 nến chạm cả 2 → tính SL (bảo thủ). */
export function hitLevel(
  p: TriggerCheck,
  high: Decimal,
  low: Decimal,
): { price: Decimal; reason: 'SL' | 'TP' } | null {
  const buy = p.side === 'BUY';
  if (p.stopLoss && (buy ? low.lte(p.stopLoss) : high.gte(p.stopLoss))) {
    return { price: p.stopLoss, reason: 'SL' };
  }
  if (p.takeProfit && (buy ? high.gte(p.takeProfit) : low.lte(p.takeProfit))) {
    return { price: p.takeProfit, reason: 'TP' };
  }
  return null;
}
