'use client';

import * as React from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  ColorType,
  createChart,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { AlertTriangle, Copy, EyeOff, Loader2, Timer, Trophy, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  API_BASE_URL,
  api,
  soloToken,
  type SoloChartCandleDto,
  type SoloChartInterval,
  type SoloParticipantDto,
  type SoloScoreboardDto,
} from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface LiveTick {
  price: number;
  bid: number;
  ask: number;
  dir: 'up' | 'down' | 'flat';
  ts: number;
}
import { formatCurrency, formatDateTimeInTz, pnlColorClass } from '@/lib/format';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';

const COLORS = [
  '#10B981',
  '#8B5CF6',
  '#3B82F6',
  '#F59E0B',
  '#EC4899',
  '#06B6D4',
  '#EF4444',
  '#84CC16',
  '#F97316',
  '#A855F7',
];
const POLL_LIVE_MS = 3_000;
const POLL_IDLE_MS = 10_000;
const REASON: Record<string, string> = {
  MANUAL: 'Đóng tay',
  SL: 'Chạm SL',
  TP: 'Chạm TP',
  TIME: 'Hết giờ',
  STOP_OUT: 'Cháy TK',
};

const TIMEFRAMES: Array<{ id: SoloChartInterval; label: string; seconds: number }> = [
  { id: '1m', label: 'M1', seconds: 60 },
  { id: '5m', label: 'M5', seconds: 300 },
  { id: '15m', label: 'M15', seconds: 900 },
  { id: '30m', label: 'M30', seconds: 1800 },
  { id: '1h', label: 'H1', seconds: 3600 },
  { id: '4h', label: 'H4', seconds: 14400 },
  { id: '1d', label: 'D1', seconds: 86400 },
];

// Client-side candle cache theo timeframe để đổi khung M1/M5/M15/H1... gần như 0ms
const candleCache = new Map<SoloChartInterval, { data: SoloChartCandleDto[]; at: number }>();
const candleInFlight = new Map<SoloChartInterval, Promise<SoloChartCandleDto[]>>();

function loadCandlesCached(interval: SoloChartInterval, maxAgeMs = 15_000): Promise<SoloChartCandleDto[]> {
  const cached = candleCache.get(interval);
  if (cached && Date.now() - cached.at < maxAgeMs) {
    return Promise.resolve(cached.data);
  }
  const existing = candleInFlight.get(interval);
  if (existing) return existing;

  const p = api
    .getSoloCandles(interval, 240)
    .then((data) => {
      candleCache.set(interval, { data, at: Date.now() });
      return data;
    })
    .finally(() => {
      candleInFlight.delete(interval);
    });
  candleInFlight.set(interval, p);
  return p;
}

function formatVnChartTime(ts: number, showSeconds = false) {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      ...(showSeconds ? { second: '2-digit' } : {}),
      hour12: false,
    }).format(new Date(ts * 1000));
  } catch {
    return '';
  }
}

function getChartTheme(isDark: boolean, showSeconds = false) {
  return {
    layout: {
      background: { type: ColorType.Solid, color: isDark ? '#111216' : '#FFFFFF' },
      textColor: isDark ? '#9CA3AF' : '#52525B',
      fontSize: 11,
      attributionLogo: false,
    },
    localization: {
      timeFormatter: (time: number) =>
        typeof time === 'number' ? formatDateTimeInTz(new Date(time * 1000).toISOString()) : String(time),
    },
    grid: {
      vertLines: {
        color: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)',
        style: LineStyle.Dashed,
      },
      horzLines: {
        color: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)',
        style: LineStyle.Dashed,
      },
    },
    rightPriceScale: {
      borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.1)',
    },
    timeScale: {
      borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.1)',
      timeVisible: true,
      secondsVisible: showSeconds,
      tickMarkFormatter: (time: number) =>
        typeof time === 'number' ? formatVnChartTime(time, showSeconds) : '',
    },
  };
}

function useChart(
  ref: React.RefObject<HTMLDivElement | null>,
  height: number,
  isDark: boolean,
  showSeconds = false,
) {
  const [chart, setChart] = React.useState<IChartApi | null>(null);
  const disposedRef = React.useRef(false);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    disposedRef.current = false;
    const c = createChart(el, { ...getChartTheme(isDark, showSeconds), width: el.clientWidth, height });
    const ro = new ResizeObserver(([e]) => {
      if (!disposedRef.current && e.contentRect.width > 0) {
        c.applyOptions({ width: e.contentRect.width });
      }
    });
    ro.observe(el);
    setChart(c);
    return () => {
      disposedRef.current = true;
      ro.disconnect();
      c.remove();
      setChart(null);
    };
    // Theme updates are applied smoothly via applyOptions below without recreating the chart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, height]);

  React.useEffect(() => {
    if (chart && !disposedRef.current) {
      chart.applyOptions(getChartTheme(isDark, showSeconds));
    }
  }, [chart, isDark, showSeconds]);

  return { chart, disposedRef };
}

function formatCountdown(ms: number) {
  if (ms <= 0) return '00:00:00';
  const s = Math.floor(ms / 1000);
  const days = Math.floor(s / 86400);
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${days > 0 ? `${days}d ` : ''}${hh}:${mm}:${ss}`;
}

/** Biểu đồ nến vàng đa khung (M1–D1): tải qua backend SWR cache + prefetch ngầm, cập nhật nến cuối theo giá live. */
function GoldChart({
  price,
  me,
  interval,
  isDark,
}: {
  price: number;
  me?: SoloParticipantDto;
  interval: SoloChartInterval;
  isDark: boolean;
}) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const { chart, disposedRef } = useChart(ref, 360, isDark);
  const series = React.useRef<ISeriesApi<'Candlestick'> | null>(null);
  const last = React.useRef<SoloChartCandleDto | null>(null);
  const [loadingTf, setLoadingTf] = React.useState(false);

  const tfSeconds = TIMEFRAMES.find((t) => t.id === interval)?.seconds ?? 60;

  React.useEffect(() => {
    if (!chart || disposedRef.current) return;
    const s = chart.addCandlestickSeries({
      upColor: '#10B981',
      downColor: '#F43F5E',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#F43F5E',
    });
    series.current = s;
    return () => {
      series.current = null;
      if (disposedRef.current) return;
      try {
        chart.removeSeries(s);
      } catch {
        // chart already disposed
      }
    };
  }, [chart, disposedRef]);

  // Tải nến theo khung đang chọn (hiển thị ngay từ cache nếu có, đồng thời prefetch M5 & M15)
  React.useEffect(() => {
    const s = series.current;
    if (!chart || !s || disposedRef.current) return;
    let cancelled = false;

    const applyBars = (rows: SoloChartCandleDto[]) => {
      if (cancelled || disposedRef.current || !series.current || rows.length === 0) return;
      series.current.setData(rows.map((x) => ({ ...x, time: x.time as UTCTimestamp })));
      last.current = { ...rows[rows.length - 1] };
      chart.timeScale().scrollToRealTime();
    };

    const cached = candleCache.get(interval);
    if (cached && cached.data.length > 0) {
      applyBars(cached.data);
      setLoadingTf(false);
    } else {
      setLoadingTf(true);
    }

    loadCandlesCached(interval, 15_000)
      .then((rows) => {
        applyBars(rows);
        // Prefetch ngầm các khung phổ biến nhất để chuyển khung tức thì
        if (interval === '1m') {
          void loadCandlesCached('5m', 30_000).catch(() => undefined);
          void loadCandlesCached('15m', 45_000).catch(() => undefined);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingTf(false);
      });

    return () => {
      cancelled = true;
    };
  }, [chart, disposedRef, interval]);

  // Cập nhật nến cuối theo giá live đúng bucket của khung thời gian đang chọn
  React.useEffect(() => {
    const s = series.current;
    if (!s || !price || disposedRef.current) return;
    const prev = last.current;
    if (!prev) return;

    const nowSec = Math.floor(Date.now() / 1000);
    // Nếu đồng hồ máy lệch quá nhiều so với thời gian nến sàn thì cập nhật thẳng nến cuối tránh hở khoảng trống
    const clockSkewed = Math.abs(nowSec - prev.time) > tfSeconds * 10;
    const bucket = clockSkewed ? prev.time : Math.floor(nowSec / tfSeconds) * tfSeconds;
    if (bucket < prev.time) return;

    const bar: SoloChartCandleDto =
      bucket === prev.time
        ? {
            ...prev,
            high: Math.max(prev.high, price),
            low: Math.min(prev.low, price),
            close: price,
          }
        : {
            time: bucket,
            open: prev.close,
            high: Math.max(prev.close, price),
            low: Math.min(prev.close, price),
            close: price,
          };

    last.current = bar;
    try {
      s.update({ ...bar, time: bar.time as UTCTimestamp });
    } catch {
      // ignore transient update race during timeframe switch
    }
  }, [price, tfSeconds, disposedRef]);

  // Vẽ đường Entry / SL / TP của các lệnh đang mở của CHÍNH MÌNH
  // Chỉ vẽ lại khi danh sách lệnh đang mở thực sự thay đổi (tránh xóa/vẽ lại mỗi lần poll 1-2s gây giật chart)
  const openPositions = React.useMemo(
    () => (me?.positions ?? []).filter((p) => !p.closeTime),
    [me?.positions],
  );
  const openPositionsSig = openPositions
    .map((p) => `${p.id}:${p.side}:${p.lots}:${p.entryPrice}:${p.stopLoss ?? ''}:${p.takeProfit ?? ''}`)
    .join('|');
  const openPositionsRef = React.useRef(openPositions);
  openPositionsRef.current = openPositions;

  React.useEffect(() => {
    const s = series.current;
    if (!s || disposedRef.current) return;
    const lines = openPositionsRef.current.flatMap((p) => [
      s.createPriceLine({
        price: +p.entryPrice,
        color: '#60A5FA',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `${p.side} ${p.lots}`,
      }),
      ...(p.stopLoss
        ? [
            s.createPriceLine({
              price: +p.stopLoss,
              color: '#F43F5E',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: 'SL',
            }),
          ]
        : []),
      ...(p.takeProfit
        ? [
            s.createPriceLine({
              price: +p.takeProfit,
              color: '#10B981',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: 'TP',
            }),
          ]
        : []),
    ]);
    return () => {
      if (disposedRef.current) return;
      lines.forEach((l) => {
        try {
          s.removePriceLine(l);
        } catch {
          // chart already disposed
        }
      });
    };
  }, [openPositionsSig, chart, disposedRef]);

  return (
    <div className="relative w-full">
      {loadingTf && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-surface/60 backdrop-blur-[1px]">
          <span className="flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs text-fg-muted shadow-card">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
            Đang tải nến...
          </span>
        </div>
      )}
      <div
        ref={ref}
        className="h-[360px] w-full overflow-hidden rounded-lg"
        aria-label={`Biểu đồ nến giá vàng khung ${interval}`}
      />
    </div>
  );
}

const DualCurve = React.memo(function DualCurve({
  players,
  isDark,
}: {
  players: SoloParticipantDto[];
  isDark: boolean;
}) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const { chart, disposedRef } = useChart(ref, 240, isDark, true);
  const seriesRef = React.useRef<Array<ISeriesApi<'Line'>>>([]);
  const lastCurveSigRef = React.useRef<string>('');

  React.useEffect(() => {
    if (!chart || disposedRef.current) return;
    lastCurveSigRef.current = '';
    const created = players.map((p, i) =>
      chart.addLineSeries({
        color: COLORS[i % COLORS.length],
        lineWidth: 2,
        title: p.displayName,
        priceFormat: { type: 'custom', formatter: (v: number) => `${v.toFixed(2)}%` },
      }),
    );
    seriesRef.current = created;
    return () => {
      seriesRef.current = [];
      if (disposedRef.current) return;
      created.forEach((s) => {
        try {
          chart.removeSeries(s);
        } catch {
          // chart already disposed
        }
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, disposedRef, players.length, players.map((p) => p.id).join(',')]);

  const curveSig = players
    .map((p) => `${p.id}:${p.curve.map((pt) => `${pt.unixTime}=${pt.roiPct}`).join(',')}`)
    .join('|');

  React.useEffect(() => {
    if (!chart || disposedRef.current || seriesRef.current.length !== players.length) return;
    if (curveSig === lastCurveSigRef.current) return;
    lastCurveSigRef.current = curveSig;
    players.forEach((p, i) => {
      const s = seriesRef.current[i];
      if (!s) return;
      let prev = 0; // time phải tăng dần nghiêm ngặt
      s.setData(
        p.curve.map((pt) => {
          const t = pt.unixTime <= prev ? prev + 1 : pt.unixTime;
          prev = t;
          return { time: t as UTCTimestamp, value: pt.roiPct };
        }),
      );
    });
    chart.timeScale().fitContent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, disposedRef, curveSig]);

  return (
    <div
      ref={ref}
      className="h-[240px] w-full overflow-hidden rounded-lg"
      aria-label="Biểu đồ % ROI của 2 người chơi"
    />
  );
});

const PlayerCard = React.memo(function PlayerCard({
  p,
  color,
  badge,
  isYou,
  live,
}: {
  p: SoloParticipantDto;
  color: string;
  badge?: React.ReactNode;
  isYou: boolean;
  live: boolean;
}) {
  const openCount = p.openCount ?? p.positions.filter((x) => !x.closeTime).length;
  return (
    <div className="rounded-xl border bg-surface p-4 shadow-card" style={{ borderColor: `${color}55` }}>
      <div className="flex items-center justify-between gap-2">
        <p className="truncate font-semibold text-fg">
          {p.displayName}{' '}
          <span className="text-xs font-normal text-fg-muted">
            ({p.role === 'HOST' ? 'Host' : 'Guest'}
            {isYou ? ' · Bạn' : ''})
          </span>
        </p>
        {badge}
      </div>
      <p className="font-num mt-3 text-3xl font-semibold" style={{ color }}>
        {p.roiPct > 0 ? '+' : ''}
        {p.roiPct.toFixed(2)}%
      </p>
      <p className="font-num text-sm text-fg-secondary">
        Equity {formatCurrency(p.equity)} ·{' '}
        <span className={pnlColorClass(p.netPnl)}>{formatCurrency(p.netPnl, 'USD', true)}</span>
      </p>
      <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
        <div>
          <p className="text-fg-muted">Thả nổi</p>
          <p className={cn('font-num', pnlColorClass(p.floatingPnl))}>
            {formatCurrency(p.floatingPnl, 'USD', true)}
          </p>
        </div>
        <div>
          <p className="text-fg-muted">{live ? 'Đang mở / Đóng' : 'Lệnh đóng'}</p>
          <p className="font-num text-fg">
            {live ? `${openCount} / ${p.tradeCount}` : p.tradeCount}
          </p>
        </div>
        <div>
          <p className="text-fg-muted">Win rate</p>
          <p className="font-num text-fg">{p.winRate}%</p>
        </div>
        <div>
          <p className="text-fg-muted">Max DD</p>
          <p className="font-num text-loss">{p.maxDrawdownPct}%</p>
        </div>
      </div>
    </div>
  );
});

function OrderPanel({
  code,
  liveTick,
  me,
  onUpdate,
  onError,
}: {
  code: string;
  liveTick: LiveTick;
  me: SoloParticipantDto;
  onUpdate: (d: SoloScoreboardDto) => void;
  onError: (m: string | null) => void;
}) {
  const [lots, setLots] = React.useState('0.10');
  const [sl, setSl] = React.useState('');
  const [tp, setTp] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const price = liveTick.price;
  const margin = (Number(lots) || 0) * price; // 100 oz / đòn bẩy 100 = lots * giá

  async function send(side: 'BUY' | 'SELL') {
    setBusy(true);
    onError(null);
    try {
      onUpdate(
        await api.soloOrder(code, {
          side,
          lots,
          stopLoss: sl || undefined,
          takeProfit: tp || undefined,
        }),
      );
      setSl('');
      setTp('');
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between">
          <span>Đặt lệnh XAU/USD</span>
          <span
            className={cn(
              'font-num text-lg font-bold transition-colors duration-150',
              liveTick.dir === 'up'
                ? 'text-emerald-400'
                : liveTick.dir === 'down'
                  ? 'text-rose-400'
                  : 'text-amber-400',
            )}
          >
            {price.toFixed(2)}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <label className="block space-y-1">
          <span className="text-xs text-fg-muted">Khối lượng (lot · 1 lot = 100 oz)</span>
          <Input inputMode="decimal" value={lots} onChange={(e) => setLots(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {['0.01', '0.05', '0.10', '0.20', '0.50'].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setLots(preset)}
              className={cn(
                'font-num rounded border px-2 py-0.5 text-[11px] transition-colors',
                lots === preset
                  ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-400'
                  : 'border-border text-fg-muted hover:text-fg',
              )}
            >
              {preset}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-xs text-fg-muted">Stop Loss</span>
            <Input inputMode="decimal" value={sl} onChange={(e) => setSl(e.target.value)} placeholder="Tuỳ chọn" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-fg-muted">Take Profit</span>
            <Input inputMode="decimal" value={tp} onChange={(e) => setTp(e.target.value)} placeholder="Tuỳ chọn" />
          </label>
        </div>
        <p className="font-num text-xs text-fg-muted">
          Ký quỹ ~{formatCurrency(margin)} · Trống {formatCurrency(me.freeMargin)} · 1:100
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button
            disabled={busy}
            onClick={() => send('SELL')}
            className="flex h-auto flex-col gap-0.5 bg-rose-600 py-2 text-white hover:bg-rose-500"
          >
            <span className="text-[10px] font-medium opacity-85">SELL (Bid)</span>
            <span className="font-num text-sm font-bold">{liveTick.bid.toFixed(2)}</span>
          </Button>
          <Button
            disabled={busy}
            onClick={() => send('BUY')}
            className="flex h-auto flex-col gap-0.5 bg-emerald-600 py-2 text-white hover:bg-emerald-500"
          >
            <span className="text-[10px] font-medium opacity-85">BUY (Ask)</span>
            <span className="font-num text-sm font-bold">{liveTick.ask.toFixed(2)}</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function SoloRoomPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { theme } = usePreferences();
  const isDark = theme === 'dark';

  const [data, setData] = React.useState<SoloScoreboardDto | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const [clockSkew, setClockSkew] = React.useState(0);
  const [joinName, setJoinName] = React.useState(() => user?.name ?? '');
  const [joinTeam, setJoinTeam] = React.useState<1 | 2>(2);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (user?.name) {
      setJoinName((prev) => prev || user.name);
    }
  }, [user?.name]);

  React.useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);
  const [bulkBusy, setBulkBusy] = React.useState<'ALL' | 'PROFIT' | 'LOSS' | null>(null);
  const [interval, setIntervalState] = React.useState<SoloChartInterval>('1m');
  const [orderTab, setOrderTab] = React.useState<'OPEN' | 'CLOSED' | 'ALL'>('OPEN');
  const [streamConnected, setStreamConnected] = React.useState(false);
  const [liveTick, setLiveTick] = React.useState<LiveTick | null>(null);

  // Prefetch ngay nến M1 song song với tải phòng để loại bỏ độ trễ nối tiếp
  React.useEffect(() => {
    void loadCandlesCached('1m', 15_000).catch(() => undefined);
  }, []);

  // Stream giá vàng realtime qua SSE (WebSocket Binance -> Backend -> Browser ~10–12 ticks/s như MT5)
  React.useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource(`${API_BASE_URL}/solo/stream`);
    es.onopen = () => setStreamConnected(true);
    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as { price?: number; bid?: number; ask?: number; ts?: number };
        if (typeof parsed.price !== 'number' || !Number.isFinite(parsed.price)) return;
        const nextPrice = parsed.price;
        const nextBid = typeof parsed.bid === 'number' ? parsed.bid : nextPrice;
        const nextAsk = typeof parsed.ask === 'number' ? parsed.ask : nextPrice;
        setLiveTick((prev) => ({
          price: nextPrice,
          bid: nextBid,
          ask: nextAsk,
          dir: !prev || nextPrice === prev.price ? (prev?.dir ?? 'flat') : nextPrice > prev.price ? 'up' : 'down',
          ts: parsed.ts ?? Date.now(),
        }));
      } catch {
        // ignore non-tick keepalive pings
      }
    };
    es.onerror = () => setStreamConnected(false);
    return () => {
      es.close();
      setStreamConnected(false);
    };
  }, []);

  const apply = React.useCallback((res: SoloScoreboardDto) => {
    setData(res);
    setClockSkew(new Date(res.serverTime).getTime() - Date.now());
  }, []);

  const load = React.useCallback(async () => {
    try {
      apply(await api.getSolo(code));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [code, apply]);

  const status = data?.status;
  React.useEffect(() => {
    void load();
    const poll = setInterval(load, status === 'ACTIVE' ? POLL_LIVE_MS : POLL_IDLE_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load, status]);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { token } = await api.joinSolo(code, {
        displayName: joinName,
        ...(data?.mode === 'TEAM' ? { team: joinTeam } : {}),
      });
      soloToken.set(code, token);
      await load();
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartEarly() {
    setBusy(true);
    try {
      apply(await api.startSolo(code));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!confirm('Huỷ phòng này?')) return;
    try {
      await api.cancelSolo(code);
      router.push('/solo');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function closePosition(id: string) {
    try {
      apply(await api.soloClose(code, id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCloseBulk(mode: 'ALL' | 'PROFIT' | 'LOSS') {
    setBulkBusy(mode);
    setError(null);
    try {
      apply(await api.soloCloseBulk(code, mode));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBulkBusy(null);
    }
  }

  if (!data) return <p className="text-sm text-fg-muted">{error ?? 'Đang tải phòng…'}</p>;

  const live = data.status === 'ACTIVE';
  const basePrice = Number(data.price);
  const activeTick: LiveTick = liveTick ?? {
    price: basePrice,
    bid: basePrice,
    ask: basePrice,
    dir: 'flat',
    ts: Date.now(),
  };

  // Tính lại tức thì Floating PnL / Equity / ROI của CHÍNH BẠN theo từng tick realtime (giật xanh/đỏ như MT5)
  const rawParticipants = data.participants;
  const liveParticipants = rawParticipants.map((p) => {
    if (!live || p.id !== data.youId || p.positions.length === 0) return p;
    const capital = Number(data.startingCapital);
    let realized = 0;
    let floating = 0;
    let usedMargin = 0;
    const updatedPositions = p.positions.map((pos) => {
      if (pos.closeTime) {
        realized += Number(pos.netPnl);
        return pos;
      }
      const entry = Number(pos.entryPrice);
      const lots = Number(pos.lots);
      const diff = pos.side === 'BUY' ? activeTick.price - entry : entry - activeTick.price;
      const pnl = Number((diff * lots * 100).toFixed(2));
      floating += pnl;
      usedMargin += lots * entry;
      return { ...pos, netPnl: pnl.toFixed(2) };
    });
    const netPnl = realized + floating;
    const equity = capital + netPnl;
    const roiPct = capital > 0 ? Number(((netPnl / capital) * 100).toFixed(2)) : 0;
    return {
      ...p,
      netPnl: netPnl.toFixed(2),
      floatingPnl: floating.toFixed(2),
      equity: equity.toFixed(2),
      freeMargin: (equity - usedMargin).toFixed(2),
      roiPct,
      positions: updatedPositions,
    };
  });

  const [a, b] = liveParticipants;
  const me = liveParticipants.find((p) => p.id === data.youId);
  const winner = liveParticipants.find((p) => p.id === data.winnerId);
  const stake = `${Number(data.stakeAmount)} ${data.stakeUnit}`;
  const remaining = data.endTime ? new Date(data.endTime).getTime() - (now + clockSkew) : 0;
  const isTeamMode = data.mode === 'TEAM';
  const modeTag = isTeamMode
    ? `Team ${data.teamSize}v${data.teamSize}`
    : data.maxPlayers === 2
      ? '1v1'
      : `1v${data.maxPlayers - 1} (${data.maxPlayers} người)`;
  const team1Players = liveParticipants.filter((p) => p.team === 1);
  const team2Players = liveParticipants.filter((p) => p.team === 2);
  const canStartEarly =
    me?.role === 'HOST' &&
    data.status === 'WAITING' &&
    (isTeamMode
      ? team1Players.length >= 1 && team2Players.length >= 1
      : liveParticipants.length >= 2);
  const rankedParticipants = React.useMemo(
    () =>
      liveParticipants
        .map((p, idx) => ({ p, color: COLORS[idx % COLORS.length] }))
        .sort((x, y) => y.p.roiPct - x.p.roiPct),
    [liveParticipants],
  );
  const liveTeams = React.useMemo(() => {
    if (!isTeamMode) return [];
    const perCap = Number(data.startingCapital) || 1;
    return ([1, 2] as const).map((tNum) => {
      const members = liveParticipants.filter((p) => p.team === tNum);
      const netPnlNum = members.reduce((s, m) => s + Number(m.netPnl), 0);
      const equityNum = members.reduce((s, m) => s + Number(m.equity), 0);
      const roiPct = members.length
        ? Number(((netPnlNum / (perCap * members.length)) * 100).toFixed(2))
        : 0;
      return {
        team: tNum,
        name: tNum === 1 ? 'Team A' : 'Team B',
        netPnl: netPnlNum.toFixed(2),
        equity: equityNum.toFixed(2),
        roiPct,
        members,
      };
    });
  }, [isTeamMode, data.startingCapital, liveParticipants]);
  const liveLeaderTeam =
    liveTeams.length === 2
      ? liveTeams[0].roiPct === liveTeams[1].roiPct
        ? null
        : liveTeams[0].roiPct > liveTeams[1].roiPct
          ? 1
          : 2
      : null;

  // Thống kê lệnh đang mở của CHÍNH BẠN cho 3 nút đóng hàng loạt
  const myPositions = me?.positions ?? [];
  const myOpenPositions = myPositions.filter((p) => !p.closeTime);
  const myClosedPositions = myPositions.filter((p) => Boolean(p.closeTime));
  const myProfitOpenCount = myOpenPositions.filter((p) => Number(p.netPnl) > 0).length;
  const myLossOpenCount = myOpenPositions.filter((p) => Number(p.netPnl) < 0).length;

  const visibleMyPositions = (
    orderTab === 'OPEN'
      ? myOpenPositions
      : orderTab === 'CLOSED'
        ? myClosedPositions
        : myPositions
  )
    .slice()
    .sort((x, y) => (x.closeTime ? 1 : 0) - (y.closeTime ? 1 : 0) || y.openTime.localeCompare(x.openTime));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-fg">Solo Vàng #{data.code}</h1>
        <Badge variant="default">{modeTag}</Badge>
        <Badge variant={live ? 'profit' : 'secondary'}>
          {data.status === 'WAITING'
            ? `Chờ đủ người (${liveParticipants.length}/${data.maxPlayers})`
            : live
              ? 'LIVE'
              : 'Đã chốt'}
        </Badge>
        {data.title && <span className="text-sm text-fg-muted">{data.title}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
          {live && (
            <span className="font-num flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-fg">
              <Timer className="h-3.5 w-3.5 text-indigo-400" /> {formatCountdown(remaining)}
            </span>
          )}
          <span className="font-num rounded-md border border-border bg-surface px-2.5 py-1 text-fg-secondary">
            Vốn {formatCurrency(data.startingCapital)}
          </span>
          <span className="font-num rounded-md border border-border bg-surface px-2.5 py-1 text-indigo-400">
            Cược {stake}
          </span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed right-4 top-16 z-50 flex max-w-sm items-start gap-2.5 rounded-xl border border-rose-500/35 bg-surface/95 px-3.5 py-3 text-sm text-rose-500 shadow-lg backdrop-blur-md dark:text-rose-300"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <span className="flex-1 leading-snug">{error}</span>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setError(null)}
            className="rounded p-0.5 text-fg-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {data.status === 'WAITING' && (
        <Card>
          <CardHeader>
            <CardTitle>
              Đang chờ đủ người ({liveParticipants.length}/{data.maxPlayers}) — {modeTag}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Danh sách người đã sẵn sàng */}
            {isTeamMode ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { team: 1 as const, label: 'Team A', list: team1Players, accent: 'text-emerald-500' },
                  { team: 2 as const, label: 'Team B', list: team2Players, accent: 'text-violet-500' },
                ].map((grp) => (
                  <div key={grp.team} className="rounded-lg border border-border bg-canvas/50 p-3">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className={grp.accent}>{grp.label}</span>
                      <span className="font-num text-fg-muted">
                        {grp.list.length}/{data.teamSize}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {grp.list.length === 0 ? (
                        <span className="text-xs text-fg-muted">Chưa có thành viên</span>
                      ) : (
                        grp.list.map((p) => (
                          <Badge key={p.id} variant={p.id === data.youId ? 'profit' : 'secondary'}>
                            {p.displayName}
                            {p.role === 'HOST' ? ' (Host)' : ''}
                          </Badge>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                {liveParticipants.map((p) => (
                  <Badge key={p.id} variant={p.id === data.youId ? 'profit' : 'secondary'}>
                    {p.displayName}
                    {p.role === 'HOST' ? ' (Host)' : ''}
                  </Badge>
                ))}
              </div>
            )}

            {me ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
                Gửi mã{' '}
                <span className="font-num rounded bg-hover px-2 py-0.5 tracking-[0.3em] text-fg">
                  {data.code}
                </span>{' '}
                cho bạn bè.
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigator.clipboard?.writeText(data.code)}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy mã phòng
                </Button>
                {canStartEarly && (
                  <Button size="sm" disabled={busy} onClick={handleStartEarly}>
                    Bắt đầu ngay ({liveParticipants.length} người)
                  </Button>
                )}
                {me.role === 'HOST' && (
                  <Button size="sm" variant="destructive" onClick={handleCancel}>
                    Huỷ phòng
                  </Button>
                )}
              </div>
            ) : (
              <form onSubmit={handleJoin} className="space-y-3">
                {isTeamMode && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-fg-muted">Chọn đội:</span>
                    <button
                      type="button"
                      disabled={team1Players.length >= data.teamSize}
                      onClick={() => setJoinTeam(1)}
                      className={cn(
                        'h-8 rounded-md border px-3 text-xs font-semibold transition-colors disabled:opacity-40',
                        joinTeam === 1
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-500'
                          : 'border-border text-fg-muted hover:text-fg',
                      )}
                    >
                      Team A ({team1Players.length}/{data.teamSize})
                    </button>
                    <button
                      type="button"
                      disabled={team2Players.length >= data.teamSize}
                      onClick={() => setJoinTeam(2)}
                      className={cn(
                        'h-8 rounded-md border px-3 text-xs font-semibold transition-colors disabled:opacity-40',
                        joinTeam === 2
                          ? 'border-violet-500/60 bg-violet-500/15 text-violet-400'
                          : 'border-border text-fg-muted hover:text-fg',
                      )}
                    >
                      Team B ({team2Players.length}/{data.teamSize})
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Input
                    required
                    maxLength={40}
                    value={joinName}
                    onChange={(e) => setJoinName(e.target.value)}
                    placeholder="Nhập biệt danh"
                    className="max-w-xs"
                  />
                  <Button type="submit" disabled={busy}>
                    {liveParticipants.length + 1 >= data.maxPlayers
                      ? 'Vào kèo & bắt đầu'
                      : 'Vào phòng chờ'}
                  </Button>
                </div>
              </form>
            )}
            <p className="text-xs text-fg-muted">
              Mỗi người {formatCurrency(data.startingCapital)} tiền demo, đánh vàng giá thật trong{' '}
              {data.durationMinutes} phút. Hết giờ tự đóng hết lệnh,{' '}
              {isTeamMode ? 'đội nào tổng % ROI cao hơn thắng.' : 'ai % ROI cao hơn thắng.'}
            </p>
          </CardContent>
        </Card>
      )}

      {data.status === 'COMPLETED' && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-amber-500 dark:text-amber-300">
          <Trophy className="h-5 w-5 shrink-0 text-amber-400" />
          {isTeamMode ? (
            data.winnerTeam ? (
              <p>
                <b>{data.winnerTeam === 1 ? 'Team A' : 'Team B'}</b> thắng kèo (
                {liveTeams[0]?.roiPct.toFixed(2)}% vs {liveTeams[1]?.roiPct.toFixed(2)}%) →{' '}
                <b>+{stake}</b>
              </p>
            ) : (
              <p>Hoà giữa 2 đội — không ai mất cược.</p>
            )
          ) : winner ? (
            <p>
              <b>{winner.displayName}</b> thắng kèo với ROI{' '}
              <b>
                {winner.roiPct >= 0 ? '+' : ''}
                {winner.roiPct.toFixed(2)}%
              </b>{' '}
              → <b>+{stake}</b>
            </p>
          ) : (
            <p>Hoà — không ai mất cược.</p>
          )}
        </div>
      )}

      {live && !me && (
        <p className="flex items-center gap-2 text-xs text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5" /> Bạn đang xem với tư cách khán giả (lệnh của 2
          người chơi được ẩn trong lúc đấu và chỉ mở khi hết giờ).
        </p>
      )}

      {/* Biểu đồ đa khung + Bảng đặt lệnh riêng của người chơi */}
      {data.status !== 'WAITING' && (
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <Card>
            <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="flex items-center gap-2.5">
                <span>XAU/USD</span>
                <span
                  className={cn(
                    'font-num inline-block min-w-[74px] text-base font-bold transition-colors duration-150',
                    activeTick.dir === 'up'
                      ? 'text-emerald-400'
                      : activeTick.dir === 'down'
                        ? 'text-rose-400'
                        : 'text-amber-400',
                  )}
                >
                  {activeTick.price.toFixed(2)}
                </span>
                {streamConnected && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    TICK LIVE
                  </span>
                )}
              </CardTitle>
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-canvas/60 p-0.5">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => setIntervalState(tf.id)}
                    className={cn(
                      'font-num rounded-md px-2 py-1 text-[11px] font-semibold transition-colors',
                      interval === tf.id
                        ? 'bg-indigo-500 text-white shadow-sm'
                        : 'text-fg-muted hover:bg-hover hover:text-fg',
                    )}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <GoldChart
                price={activeTick.price}
                me={me}
                interval={interval}
                isDark={isDark}
              />
            </CardContent>
          </Card>

          {live && me ? (
            <OrderPanel code={code} liveTick={activeTick} me={me} onUpdate={apply} onError={setError} />
          ) : (
            <Card className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm">
                  <span>{data.status === 'COMPLETED' ? 'Tổng kết kèo' : 'Thông tin thị trường'}</span>
                  <span className="font-num text-base font-bold text-amber-400">
                    {activeTick.price.toFixed(2)}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="space-y-1.5 rounded-lg border border-border bg-canvas/50 p-3">
                  <div className="flex justify-between">
                    <span className="text-fg-muted">Trạng thái</span>
                    <span className="font-semibold text-fg">
                      {data.status === 'COMPLETED' ? 'Đã chốt kết quả' : 'Đang đấu (Khán giả)'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fg-muted">Vốn gốc mỗi bên</span>
                    <span className="font-num text-fg">{formatCurrency(data.startingCapital)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fg-muted">Mức cược</span>
                    <span className="font-num font-semibold text-indigo-400">{stake}</span>
                  </div>
                  {data.startTime && (
                    <div className="flex justify-between">
                      <span className="text-fg-muted">Bắt đầu</span>
                      <span className="font-num text-fg-secondary">{formatDateTimeInTz(data.startTime)}</span>
                    </div>
                  )}
                  {data.endTime && (
                    <div className="flex justify-between">
                      <span className="text-fg-muted">Kết thúc</span>
                      <span className="font-num text-fg-secondary">{formatDateTimeInTz(data.endTime)}</span>
                    </div>
                  )}
                  {data.status === 'COMPLETED' && (
                    <div className="flex justify-between border-t border-border pt-2">
                      <span className="text-fg-muted">Kết quả</span>
                      <span className="font-semibold text-amber-400">
                        {winner ? `${winner.displayName} (+${stake})` : 'Hoà'}
                      </span>
                    </div>
                  )}
                </div>
                {data.status === 'COMPLETED' && (
                  <Button size="sm" className="w-full" onClick={() => router.push('/solo')}>
                    Tạo kèo mới / Tái đấu
                  </Button>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Giao diện lệnh RIÊNG của người chơi khi đang đấu (kèm 3 nút đóng hàng loạt) */}
      {live && me && (
        <Card>
          <CardHeader className="flex flex-col gap-3 pb-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <CardTitle>Lệnh của bạn ({me.displayName})</CardTitle>
              <div className="flex items-center gap-1 rounded-lg border border-border bg-canvas/60 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setOrderTab('OPEN')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                    orderTab === 'OPEN'
                      ? 'bg-indigo-500/20 text-indigo-400'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  Đang mở ({myOpenPositions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setOrderTab('CLOSED')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                    orderTab === 'CLOSED'
                      ? 'bg-indigo-500/20 text-indigo-400'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  Đã đóng ({myClosedPositions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setOrderTab('ALL')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                    orderTab === 'ALL'
                      ? 'bg-indigo-500/20 text-indigo-400'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  Tất cả ({myPositions.length})
                </button>
              </div>
              <span className="flex items-center gap-1 text-[11px] text-fg-muted">
                <EyeOff className="h-3.5 w-3.5" /> Lệnh đối thủ được ẩn đến khi hết giờ
              </span>
            </div>

            {/* 3 nút đóng hàng loạt */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={bulkBusy !== null || myProfitOpenCount === 0}
                onClick={() => handleCloseBulk('PROFIT')}
                className="border-emerald-500/35 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
              >
                {bulkBusy === 'PROFIT' ? 'Đang chốt...' : `Đóng đang lãi (${myProfitOpenCount})`}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={bulkBusy !== null || myLossOpenCount === 0}
                onClick={() => handleCloseBulk('LOSS')}
                className="border-rose-500/35 bg-rose-500/15 text-rose-400 hover:bg-rose-500/25"
              >
                {bulkBusy === 'LOSS' ? 'Đang cắt...' : `Đóng đang lỗ (${myLossOpenCount})`}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={bulkBusy !== null || myOpenPositions.length === 0}
                onClick={() => handleCloseBulk('ALL')}
              >
                {bulkBusy === 'ALL' ? 'Đang đóng...' : `Đóng tất cả (${myOpenPositions.length})`}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="text-fg-muted">
                <tr>
                  <th className="py-2 font-medium">Chiều</th>
                  <th className="font-medium">Lot</th>
                  <th className="font-medium">Giá vào</th>
                  <th className="font-medium">SL / TP</th>
                  <th className="font-medium">Giá ra</th>
                  <th className="font-medium">Trạng thái</th>
                  <th className="text-right font-medium">PnL</th>
                  <th />
                </tr>
              </thead>
              <tbody className="font-num">
                {visibleMyPositions.map((t) => (
                  <tr key={t.id} className="border-t border-border">
                    <td className={cn('py-2 font-semibold', t.side === 'BUY' ? 'text-profit' : 'text-loss')}>
                      {t.side}
                    </td>
                    <td className="text-fg-secondary">{Number(t.lots)}</td>
                    <td className="text-fg">{t.entryPrice}</td>
                    <td className="text-fg-muted">
                      {t.stopLoss ?? '—'} / {t.takeProfit ?? '—'}
                    </td>
                    <td className="text-fg">{t.exitPrice ?? '—'}</td>
                    <td className="text-fg-muted">
                      {t.closeTime ? (
                        `${REASON[t.closeReason ?? ''] ?? t.closeReason} · ${formatDateTimeInTz(t.closeTime)}`
                      ) : (
                        <span className="text-sky-400">Đang mở</span>
                      )}
                    </td>
                    <td className={cn('text-right font-semibold', pnlColorClass(t.netPnl))}>
                      {formatCurrency(t.netPnl, 'USD', true)}
                    </td>
                    <td className="pl-2 text-right">
                      {!t.closeTime && (
                        <Button size="sm" variant="destructive" onClick={() => closePosition(t.id)}>
                          Đóng
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visibleMyPositions.length === 0 && (
              <p className="py-4 text-center text-sm text-fg-muted">
                {orderTab === 'OPEN'
                  ? 'Bạn chưa có lệnh nào đang mở.'
                  : orderTab === 'CLOSED'
                    ? 'Bạn chưa có lệnh nào đã đóng.'
                    : 'Bạn chưa vào lệnh nào trong kèo này.'}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Bảng tỷ số nhiều người / Team + Equity Curve */}
      {liveParticipants.length >= 2 && data.status !== 'WAITING' && (
        <>
          {isTeamMode && liveTeams.length === 2 && (
            <div className="grid gap-4 md:grid-cols-2">
              {liveTeams.map((tm) => {
                const isLead = (data.winnerTeam ?? liveLeaderTeam) === tm.team;
                const teamColor = tm.team === 1 ? '#10B981' : '#8B5CF6';
                return (
                  <div
                    key={tm.team}
                    className="rounded-xl border border-border bg-surface p-4 space-y-2.5"
                    style={{ borderColor: isLead ? `${teamColor}66` : undefined }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: teamColor }}
                        />
                        <span className="text-base font-bold text-fg">{tm.name}</span>
                        <span className="text-xs text-fg-muted">({tm.members.length} thành viên)</span>
                      </div>
                      {isLead && (
                        <Badge variant="profit">
                          {data.status === 'COMPLETED' ? 'WINNER' : 'DẪN'}
                        </Badge>
                      )}
                    </div>
                    <div>
                      <p className="font-num text-3xl font-bold" style={{ color: teamColor }}>
                        {tm.roiPct >= 0 ? '+' : ''}
                        {tm.roiPct.toFixed(2)}%
                      </p>
                      <p className="font-num mt-0.5 text-xs text-fg-muted">
                        Tổng Equity {formatCurrency(tm.equity)} ·{' '}
                        <span className={pnlColorClass(tm.netPnl)}>
                          {formatCurrency(tm.netPnl, 'USD', true)}
                        </span>
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div
            className={cn(
              'grid gap-4',
              rankedParticipants.length >= 3 ? 'md:grid-cols-2 xl:grid-cols-3' : 'md:grid-cols-2',
            )}
          >
            {rankedParticipants.map(({ p, color }, rankIdx) => {
              const isLeader = !isTeamMode && (data.winnerId ?? data.leaderId) === p.id;
              return (
                <PlayerCard
                  key={p.id}
                  p={p}
                  color={color}
                  isYou={p.id === data.youId}
                  live={live}
                  badge={
                    <div className="flex items-center gap-1.5">
                      {isTeamMode && p.team && (
                        <Badge variant="secondary">{p.team === 1 ? 'Team A' : 'Team B'}</Badge>
                      )}
                      {isLeader ? (
                        <Badge variant="profit">
                          {data.status === 'COMPLETED' ? 'WINNER' : '#1 DẪN'}
                        </Badge>
                      ) : (
                        !isTeamMode && <Badge variant="secondary">#{rankIdx + 1}</Badge>
                      )}
                    </div>
                  }
                />
              );
            })}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>
                {liveParticipants.length > 2
                  ? `Equity Curve (${liveParticipants.length} người chơi · % ROI)`
                  : 'Dual Equity Curve (% ROI)'}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <DualCurve players={liveParticipants} isDark={isDark} />
            </CardContent>
          </Card>

          {/* Chỉ mở lịch sử lệnh các bên SAU KHI KÈO ĐÃ CHỐT (COMPLETED) */}
          {data.status === 'COMPLETED' && (
            <Card>
              <CardHeader>
                <CardTitle>
                  Lịch sử lệnh tất cả người chơi ({liveParticipants.length} người · Đã mở khoá sau trận)
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="text-fg-muted">
                    <tr>
                      <th className="py-2 font-medium">Người chơi</th>
                      <th className="font-medium">Chiều</th>
                      <th className="font-medium">Lot</th>
                      <th className="font-medium">Vào</th>
                      <th className="font-medium">SL / TP</th>
                      <th className="font-medium">Ra</th>
                      <th className="font-medium">Trạng thái</th>
                      <th className="text-right font-medium">PnL</th>
                    </tr>
                  </thead>
                  <tbody className="font-num">
                    {liveParticipants
                      .flatMap((p, i) =>
                        p.positions.map((t) => ({ ...t, who: p, color: COLORS[i % COLORS.length] })),
                      )
                      .sort((x, y) => y.openTime.localeCompare(x.openTime))
                      .map((t) => (
                        <tr key={t.id} className="border-t border-border">
                          <td className="py-2 font-medium" style={{ color: t.color }}>
                            {t.who.displayName}
                            {t.who.team ? ` (${t.who.team === 1 ? 'A' : 'B'})` : ''}
                          </td>
                          <td className={t.side === 'BUY' ? 'text-profit' : 'text-loss'}>
                            {t.side}
                          </td>
                          <td className="text-fg-secondary">{Number(t.lots)}</td>
                          <td className="text-fg">{t.entryPrice}</td>
                          <td className="text-fg-muted">
                            {t.stopLoss ?? '—'} / {t.takeProfit ?? '—'}
                          </td>
                          <td className="text-fg">{t.exitPrice ?? '—'}</td>
                          <td className="text-fg-muted">
                            {t.closeTime
                              ? `${REASON[t.closeReason ?? ''] ?? t.closeReason} · ${formatDateTimeInTz(t.closeTime)}`
                              : 'Đang mở'}
                          </td>
                          <td className={cn('text-right font-semibold', pnlColorClass(t.netPnl))}>
                            {formatCurrency(t.netPnl, 'USD', true)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {liveParticipants.every((p) => p.positions.length === 0) && (
                  <p className="py-4 text-center text-sm text-fg-muted">Không có lệnh nào trong kèo.</p>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
