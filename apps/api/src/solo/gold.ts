import { ServiceUnavailableException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { EnvHttpProxyAgent, WebSocket as UndiciWebSocket, fetch } from 'undici';

// Tự đi qua proxy nếu máy có HTTP(S)_PROXY (mạng công ty), không có thì gọi thẳng. Tôn trọng NO_PROXY.
const dispatcher = new EnvHttpProxyAgent();

// ponytail: PAXG (1 token = 1 oz vàng) bám sát XAU spot, miễn phí 24/7, không cần API key.
// Muốn giá XAUUSD của sàn thì thay nguồn ở file này.
const BINANCE = 'https://data-api.binance.vision/api/v3';
const BINANCE_WS = 'wss://data-stream.binance.vision/stream?streams=paxgusdt@bookTicker/paxgusdt@aggTrade';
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

// ---------- Real-time WebSocket Tick Hub (20–30 ticks/s như MT5) ----------
let latestTick: GoldTick | null = null;
let wsConn: InstanceType<typeof UndiciWebSocket> | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let lastEmitAt = 0;
let lastEmitKey = '';
const tickListeners = new Set<(tick: GoldTick) => void>();

function emitTick(tick: GoldTick) {
  latestTick = tick;
  cache = { price: new Decimal(tick.price.toFixed(2)), at: tick.ts };

  const key = `${tick.price.toFixed(2)}:${tick.bid.toFixed(2)}:${tick.ask.toFixed(2)}`;
  const now = Date.now();
  // Đẩy ngay lập tức khi giá đổi (tối đa ~12 lần/giây để mượt 60fps trên mọi trình duyệt)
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
          const bid = Number(d.b);
          const ask = Number(d.a);
          if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
            // Giống MT5: nến & giá chart bám sát giá Bid theo từng tick 0.01
            emitTick({ price: bid, bid, ask, ts: now });
          }
        } else if (msg.stream?.endsWith('@aggTrade') && d.p) {
          const tradePrice = Number(d.p);
          if (Number.isFinite(tradePrice) && tradePrice > 0) {
            const bid = latestTick?.bid ?? tradePrice;
            const ask = latestTick?.ask ?? tradePrice;
            emitTick({ price: tradePrice, bid, ask, ts: now });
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
  if (latestTick) {
    listener(latestTick);
  } else {
    void getGoldPrice()
      .then((p) => {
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

export async function getGoldPrice(): Promise<Decimal> {
  if (latestTick && Date.now() - latestTick.ts < 5_000) {
    return new Decimal(latestTick.price.toFixed(2));
  }
  if (cache && Date.now() - cache.at < 1000) return cache.price;
  const { price } = await binance<{ price: string }>(`/ticker/price?symbol=${SYMBOL}`);
  cache = { price: new Decimal(price), at: Date.now() };
  return cache.price;
}

async function fetchChartCandlesFresh(interval: ChartInterval, limit: number): Promise<ChartCandle[]> {
  const key = `${interval}:${limit}`;
  const existing = chartInFlight.get(key);
  if (existing) return existing;

  const promise = binance<Array<[number, string, string, string, string]>>(
    `/klines?symbol=${SYMBOL}&interval=${interval}&limit=${limit}`,
  )
    .then((rows) => {
      const data: ChartCandle[] = rows.map((r) => ({
        time: Math.floor(r[0] / 1000),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
      }));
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
 * Nếu có cache cũ quá TTL thì trả ngay cache cũ và tự làm mới ngầm để đổi khung gần như 0ms.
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

/** Nến 1 phút trong [fromMs, toMs], tự phân trang 1000 nến/lần. */
export async function getCandles(fromMs: number, toMs: number): Promise<Candle[]> {
  const out: Candle[] = [];
  let start = fromMs;
  while (start <= toMs) {
    const rows = await binance<Array<[number, string, string, string, string]>>(
      `/klines?symbol=${SYMBOL}&interval=1m&startTime=${start}&endTime=${toMs}&limit=1000`,
    );
    for (const r of rows) {
      out.push({ openTime: r[0], high: new Decimal(r[2]), low: new Decimal(r[3]), close: new Decimal(r[4]) });
    }
    if (rows.length < 1000) break;
    start = rows[rows.length - 1][0] + 60_000;
  }
  return out;
}

export function positionPnl(side: Side, lots: Decimal.Value, entry: Decimal.Value, exit: Decimal.Value): Decimal {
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
export function hitLevel(p: TriggerCheck, high: Decimal, low: Decimal): { price: Decimal; reason: 'SL' | 'TP' } | null {
  const buy = p.side === 'BUY';
  if (p.stopLoss && (buy ? low.lte(p.stopLoss) : high.gte(p.stopLoss))) return { price: p.stopLoss, reason: 'SL' };
  if (p.takeProfit && (buy ? high.gte(p.takeProfit) : low.lte(p.takeProfit))) return { price: p.takeProfit, reason: 'TP' };
  return null;
}
