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
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  EyeOff,
  Loader2,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SoloOrderPanel, type SoloLiveTick } from '@/components/solo/solo-order-panel';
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
import { formatCurrency, formatDateTimeInTz, pnlColorClass } from '@/lib/format';
import { usePreferences } from '@/lib/preferences-context';
import {
  getSoloSoundMuted,
  playSoloSound,
  setSoloSoundMuted,
  triggerSoloHaptic,
} from '@/lib/solo-sound';
import { cn } from '@/lib/utils';

type SoloToastVariant = 'success' | 'loss' | 'win' | 'error' | 'info';
interface SoloToast {
  id: number;
  variant: SoloToastVariant;
  message: string;
}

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
const REASON_VI: Record<string, string> = {
  MANUAL: 'Đóng tay',
  SL: 'Chạm SL',
  TP: 'Chạm TP',
  TIME: 'Hết giờ',
  STOP_OUT: 'Cháy TK',
};
const REASON_EN: Record<string, string> = {
  MANUAL: 'Manual',
  SL: 'SL Hit',
  TP: 'TP Hit',
  TIME: 'Time Up',
  STOP_OUT: 'Stop Out',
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
    const c = createChart(el, {
      ...getChartTheme(isDark, showSeconds),
      width: el.clientWidth,
      height: el.clientHeight || height,
    });
    const ro = new ResizeObserver(([e]) => {
      if (!disposedRef.current && e.contentRect.width > 0) {
        c.applyOptions({
          width: e.contentRect.width,
          ...(e.contentRect.height > 0 ? { height: e.contentRect.height } : {}),
        });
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
        className="h-[250px] w-full overflow-hidden rounded-lg lg:h-[360px]"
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
  vi,
}: {
  p: SoloParticipantDto;
  color: string;
  badge?: React.ReactNode;
  isYou: boolean;
  live: boolean;
  vi: boolean;
}) {
  const openCount = p.openCount ?? p.positions.filter((x) => !x.closeTime).length;
  return (
    <div className="rounded-xl border bg-surface p-4 shadow-card" style={{ borderColor: `${color}55` }}>
      <div className="flex items-center justify-between gap-2">
        <p className="truncate font-semibold text-fg">
          {p.displayName}{' '}
          <span className="text-xs font-normal text-fg-muted">
            ({p.role === 'HOST' ? 'Host' : 'Guest'}
            {isYou ? (vi ? ' · Bạn' : ' · You') : ''})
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
          <p className="text-fg-muted">{vi ? 'Thả nổi' : 'Floating'}</p>
          <p className={cn('font-num', pnlColorClass(p.floatingPnl))}>
            {formatCurrency(p.floatingPnl, 'USD', true)}
          </p>
        </div>
        <div>
          <p className="text-fg-muted">
            {live ? (vi ? 'Đang mở / Đóng' : 'Open / Closed') : vi ? 'Lệnh đóng' : 'Closed'}
          </p>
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

export default function SoloRoomPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { theme, locale } = usePreferences();
  const isDark = theme === 'dark';
  const vi = locale === 'vi';

  const [data, setData] = React.useState<SoloScoreboardDto | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [toasts, setToasts] = React.useState<SoloToast[]>([]);
  const toastSeqRef = React.useRef(0);
  const toastTimersRef = React.useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const [muted, setMuted] = React.useState(false);
  const mutedRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  const lastServerTimeRef = React.useRef(0);
  const lastLoadErrorRef = React.useRef<string | null>(null);

  const [now, setNow] = React.useState(() => Date.now());
  const [clockSkew, setClockSkew] = React.useState(0);
  const [joinName, setJoinName] = React.useState(() => user?.name ?? '');
  const [joinTeam, setJoinTeam] = React.useState<1 | 2>(2);
  const [busy, setBusy] = React.useState(false);
  const [bulkBusy, setBulkBusy] = React.useState<'ALL' | 'PROFIT' | 'LOSS' | null>(null);
  const bulkBusyRef = React.useRef(false);
  const [closingIds, setClosingIds] = React.useState<Set<string>>(() => new Set());
  const closingIdsRef = React.useRef<Set<string>>(new Set());

  const [interval, setIntervalState] = React.useState<SoloChartInterval>('1m');
  const [orderTab, setOrderTab] = React.useState<'OPEN' | 'CLOSED' | 'ALL'>('OPEN');
  const [streamConnected, setStreamConnected] = React.useState(false);
  const [liveTick, setLiveTick] = React.useState<SoloLiveTick | null>(null);

  const buyBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const sellBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const prevStatusRef = React.useRef<SoloScoreboardDto['status'] | null>(null);
  const seenClosedIdsRef = React.useRef<Set<string> | null>(null);

  React.useEffect(() => {
    const initialMuted = getSoloSoundMuted();
    mutedRef.current = initialMuted;
    setMuted(initialMuted);
  }, []);

  React.useEffect(() => {
    prevStatusRef.current = null;
    seenClosedIdsRef.current = null;
    lastServerTimeRef.current = 0;
    lastLoadErrorRef.current = null;
  }, [code]);

  React.useEffect(() => {
    mountedRef.current = true;
    const timers = toastTimersRef.current;
    return () => {
      mountedRef.current = false;
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const dismissToast = React.useCallback((id: number) => {
    const t = toastTimersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const pushToast = React.useCallback((variant: SoloToastVariant, message: string) => {
    if (!mountedRef.current) return;
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, variant, message }]);
    const timer = setTimeout(() => {
      toastTimersRef.current.delete(id);
      if (mountedRef.current) {
        setToasts((prev) => prev.filter((x) => x.id !== id));
      }
    }, 3600);
    toastTimersRef.current.set(id, timer);
  }, []);

  const toggleMute = React.useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setSoloSoundMuted(next);
    setMuted(next);
    if (!next) playSoloSound('manualClose');
  }, []);

  React.useEffect(() => {
    if (user?.name) {
      setJoinName((prev) => prev || user.name);
    }
  }, [user?.name]);

  // Prefetch ngay nến M1 song song với tải phòng để loại bỏ độ trễ nối tiếp
  React.useEffect(() => {
    void loadCandlesCached('1m', 15_000).catch(() => undefined);
  }, []);

  // Stream giá vàng realtime qua SSE (Swissquote BBO / Binance PAXG -> Backend -> Browser)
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

  const apply = React.useCallback(
    (res: SoloScoreboardDto, opts?: { silentClosedIds?: string[]; force?: boolean }) => {
      if (!mountedRef.current) return;
      const serverMs = new Date(res.serverTime).getTime();
      if (!opts?.force && Number.isFinite(serverMs) && serverMs < lastServerTimeRef.current) {
        return; // bỏ qua poll cũ về muộn hơn response mới nhất
      }
      if (Number.isFinite(serverMs) && serverMs > lastServerTimeRef.current) {
        lastServerTimeRef.current = serverMs;
      }

      const myP = res.participants.find((p) => p.id === res.youId);
      const closedPositions = (myP?.positions ?? []).filter((pos) => Boolean(pos.closeTime));

      if (seenClosedIdsRef.current === null) {
        seenClosedIdsRef.current = new Set(closedPositions.map((pos) => pos.id));
        prevStatusRef.current = res.status;
      } else {
        const seen = seenClosedIdsRef.current;
        if (opts?.silentClosedIds) {
          for (const id of opts.silentClosedIds) seen.add(id);
        }

        // Detect server-triggered closes (TP, SL, STOP_OUT) — append-only seen set prevents replay
        let playedCloseCue = false;
        for (const pos of closedPositions) {
          if (seen.has(pos.id)) continue;
          seen.add(pos.id);
          const pnlStr = formatCurrency(pos.netPnl, 'USD', true);
          if (pos.closeReason === 'TP') {
            pushToast(
              'success',
              vi
                ? `Chạm TP · ${pos.side} ${Number(pos.lots)} lot · ${pnlStr}`
                : `TP Hit · ${pos.side} ${Number(pos.lots)} lots · ${pnlStr}`,
            );
            if (!playedCloseCue) {
              playSoloSound('tpHit');
              triggerSoloHaptic(15);
              playedCloseCue = true;
            }
          } else if (pos.closeReason === 'SL') {
            pushToast(
              'loss',
              vi
                ? `Chạm SL · ${pos.side} ${Number(pos.lots)} lot · ${pnlStr}`
                : `SL Hit · ${pos.side} ${Number(pos.lots)} lots · ${pnlStr}`,
            );
            if (!playedCloseCue) {
              playSoloSound('slHit');
              playedCloseCue = true;
            }
          } else if (pos.closeReason === 'STOP_OUT') {
            pushToast(
              'loss',
              vi ? 'Cháy tài khoản (Stop Out)' : 'Account Stop Out',
            );
            if (!playedCloseCue) {
              playSoloSound('slHit');
              playedCloseCue = true;
            }
          }
        }

        // Detect match completion (ACTIVE -> COMPLETED) for both FFA and TEAM modes
        if (prevStatusRef.current === 'ACTIVE' && res.status === 'COMPLETED') {
          const stakeText = `${Number(res.stakeAmount)} ${res.stakeUnit}`;
          if (res.mode === 'TEAM') {
            if (res.winnerTeam && myP?.team === res.winnerTeam) {
              const teamLabel = res.winnerTeam === 1 ? 'Team A' : 'Team B';
              pushToast(
                'win',
                vi
                  ? `Chiến thắng! ${teamLabel} +${stakeText}`
                  : `Victory! ${teamLabel} +${stakeText}`,
              );
              playSoloSound('matchWin');
              triggerSoloHaptic(25);
            } else if (res.winnerTeam === null) {
              pushToast('info', vi ? 'Hết giờ · Hoà giữa 2 đội!' : 'Time up · Draw!');
              playSoloSound('matchEnd');
            } else {
              const teamLabel = res.winnerTeam === 1 ? 'Team A' : 'Team B';
              pushToast(
                'info',
                vi ? `Hết giờ · ${teamLabel} thắng` : `Time up · ${teamLabel} wins`,
              );
              playSoloSound('matchEnd');
            }
          } else if (res.winnerId && res.winnerId === res.youId) {
            pushToast(
              'win',
              vi ? `Chiến thắng! +${stakeText}` : `Victory! +${stakeText}`,
            );
            playSoloSound('matchWin');
            triggerSoloHaptic(25);
          } else if (res.winnerId === null) {
            pushToast('info', vi ? 'Hết giờ · Hoà trận đấu!' : 'Time up · Draw!');
            playSoloSound('matchEnd');
          } else {
            const winPlayer = res.participants.find((p) => p.id === res.winnerId);
            pushToast(
              'info',
              vi
                ? `Hết giờ · ${winPlayer?.displayName ?? 'Đối thủ'} thắng`
                : `Time up · ${winPlayer?.displayName ?? 'Opponent'} wins`,
            );
            playSoloSound('matchEnd');
          }
        }
        prevStatusRef.current = res.status;
      }

      lastLoadErrorRef.current = null;
      setLoadError(null);
      setData(res);
      setClockSkew(serverMs - Date.now());
    },
    [pushToast, vi],
  );

  const load = React.useCallback(async () => {
    try {
      apply(await api.getSolo(code));
    } catch (e) {
      if (!mountedRef.current) return;
      const msg = (e as Error).message;
      setLoadError(msg);
      if (lastLoadErrorRef.current !== msg) {
        lastLoadErrorRef.current = msg;
        pushToast('error', msg);
      }
    }
  }, [code, apply, pushToast]);

  const status = data?.status;
  const canTrade = status === 'ACTIVE' && Boolean(data?.youId);

  React.useEffect(() => {
    void load();
    const poll = setInterval(load, status === 'ACTIVE' ? POLL_LIVE_MS : POLL_IDLE_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load, status]);

  // Desktop keyboard shortcuts: B = focus BUY, S = focus SELL, M = toggle sound (never collides with Cmd/Ctrl+B)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest('[role="dialog"], [role="listbox"], [role="menu"]')))
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'm') {
        e.preventDefault();
        toggleMute();
        return;
      }
      if (!canTrade) return;
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const scrollBehavior: ScrollBehavior = reduceMotion ? 'auto' : 'smooth';
      if (key === 'b' && buyBtnRef.current) {
        e.preventDefault();
        buyBtnRef.current.scrollIntoView({ block: 'nearest', behavior: scrollBehavior });
        buyBtnRef.current.focus();
      } else if (key === 's' && sellBtnRef.current) {
        e.preventDefault();
        sellBtnRef.current.scrollIntoView({ block: 'nearest', behavior: scrollBehavior });
        sellBtnRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canTrade, toggleMute]);

  const handleOrderSuccess = React.useCallback(
    (res: SoloScoreboardDto, meta: { side: 'BUY' | 'SELL'; lots: string; price: number }) => {
      if (!mountedRef.current) return;
      apply(res, { force: true });
      playSoloSound('orderFilled');
      triggerSoloHaptic(10);
      pushToast(
        'success',
        vi
          ? `Khớp ${meta.side} ${meta.lots} lot @ ${meta.price.toFixed(2)}`
          : `Filled ${meta.side} ${meta.lots} lots @ ${meta.price.toFixed(2)}`,
      );
    },
    [apply, pushToast, vi],
  );

  const handleOrderError = React.useCallback(
    (msg: string) => {
      if (!mountedRef.current) return;
      playSoloSound('error');
      pushToast('error', msg);
    },
    [pushToast],
  );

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
    } catch (err) {
      playSoloSound('error');
      pushToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartEarly() {
    setBusy(true);
    try {
      apply(await api.startSolo(code));
    } catch (err) {
      playSoloSound('error');
      pushToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!confirm(vi ? 'Huỷ phòng này?' : 'Cancel this room?')) return;
    try {
      await api.cancelSolo(code);
      router.push('/solo');
    } catch (err) {
      playSoloSound('error');
      pushToast('error', (err as Error).message);
    }
  }

  async function closePosition(id: string) {
    if (closingIdsRef.current.has(id) || bulkBusyRef.current) return;
    closingIdsRef.current.add(id);
    setClosingIds(new Set(closingIdsRef.current));
    try {
      const res = await api.soloClose(code, id);
      if (!mountedRef.current) return;
      const closed = res.participants
        .find((p) => p.id === res.youId)
        ?.positions.find((p) => p.id === id);
      const alreadySeen = seenClosedIdsRef.current?.has(id) ?? false;
      const closedManually = closed?.closeReason === 'MANUAL' && !alreadySeen;
      apply(res, {
        force: true,
        ...(closedManually ? { silentClosedIds: [id] } : {}),
      });
      if (closedManually && closed) {
        const pnlNum = Number(closed.netPnl);
        playSoloSound('manualClose');
        triggerSoloHaptic(10);
        pushToast(
          pnlNum >= 0 ? 'success' : 'loss',
          vi
            ? `Đã đóng ${closed.side} ${Number(closed.lots)} lot · ${formatCurrency(closed.netPnl, 'USD', true)}`
            : `Closed ${closed.side} ${Number(closed.lots)} lots · ${formatCurrency(closed.netPnl, 'USD', true)}`,
        );
      }
    } catch (err) {
      if (!mountedRef.current) return;
      playSoloSound('error');
      pushToast('error', (err as Error).message);
    } finally {
      closingIdsRef.current.delete(id);
      if (mountedRef.current) setClosingIds(new Set(closingIdsRef.current));
    }
  }

  async function handleCloseBulk(mode: 'ALL' | 'PROFIT' | 'LOSS') {
    if (bulkBusyRef.current || closingIdsRef.current.size > 0) return;
    bulkBusyRef.current = true;
    setBulkBusy(mode);
    const openBefore = new Set(
      (data?.participants.find((p) => p.id === data.youId)?.positions ?? [])
        .filter((p) => !p.closeTime)
        .map((p) => p.id),
    );
    try {
      const res = await api.soloCloseBulk(code, mode);
      if (!mountedRef.current) return;
      const myAfter = res.participants.find((p) => p.id === res.youId)?.positions ?? [];
      const seen = seenClosedIdsRef.current;
      const newlyClosedManual = myAfter.filter(
        (p) =>
          openBefore.has(p.id) &&
          Boolean(p.closeTime) &&
          p.closeReason === 'MANUAL' &&
          !(seen?.has(p.id) ?? false),
      );
      apply(res, {
        force: true,
        ...(newlyClosedManual.length > 0
          ? { silentClosedIds: newlyClosedManual.map((p) => p.id) }
          : {}),
      });
      if (newlyClosedManual.length > 0) {
        const sumPnl = newlyClosedManual.reduce((acc, p) => acc + Number(p.netPnl), 0);
        playSoloSound('manualClose');
        triggerSoloHaptic(12);
        pushToast(
          sumPnl >= 0 ? 'success' : 'loss',
          vi
            ? `Đã đóng ${newlyClosedManual.length} lệnh · ${formatCurrency(sumPnl, 'USD', true)}`
            : `Closed ${newlyClosedManual.length} positions · ${formatCurrency(sumPnl, 'USD', true)}`,
        );
      }
    } catch (err) {
      if (!mountedRef.current) return;
      playSoloSound('error');
      pushToast('error', (err as Error).message);
    } finally {
      bulkBusyRef.current = false;
      if (mountedRef.current) setBulkBusy(null);
    }
  }

  if (!data) return <p className="text-sm text-fg-muted">{loadError ?? (vi ? 'Đang tải phòng…' : 'Loading room…')}</p>;

  const live = data.status === 'ACTIVE';
  const basePrice = Number(data.price);
  const activeTick: SoloLiveTick = liveTick ?? {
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

  const me = liveParticipants.find((p) => p.id === data.youId);
  const winner = liveParticipants.find((p) => p.id === data.winnerId);
  const stake = `${Number(data.stakeAmount)} ${data.stakeUnit}`;
  const remaining = data.endTime ? new Date(data.endTime).getTime() - (now + clockSkew) : 0;
  const reasonMap = vi ? REASON_VI : REASON_EN;
  const isTeamMode = data.mode === 'TEAM';
  const modeTag = isTeamMode
    ? `Team ${data.teamSize}v${data.teamSize}`
    : data.maxPlayers === 2
      ? '1v1'
      : vi
        ? `1v${data.maxPlayers - 1} (${data.maxPlayers} người)`
        : `1v${data.maxPlayers - 1} (${data.maxPlayers} players)`;
  const team1Players = liveParticipants.filter((p) => p.team === 1);
  const team2Players = liveParticipants.filter((p) => p.team === 2);
  const canStartEarly =
    me?.role === 'HOST' &&
    data.status === 'WAITING' &&
    (isTeamMode
      ? team1Players.length >= 1 && team2Players.length >= 1
      : liveParticipants.length >= 2);
  const rankedParticipants = liveParticipants
    .map((p, idx) => ({ p, color: COLORS[idx % COLORS.length] }))
    .sort((x, y) => y.p.roiPct - x.p.roiPct);
  const liveTeams = !isTeamMode
    ? []
    : ([1, 2] as const).map((tNum) => {
        const perCap = Number(data.startingCapital) || 1;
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
    <div className={cn('space-y-4 sm:space-y-5', live && me && 'pb-24 md:pb-0')}>
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <h1 className="text-lg font-semibold tracking-tight text-fg sm:text-xl">
          {vi ? `Solo Vàng #${data.code}` : `Solo Gold #${data.code}`}
        </h1>
        <Badge variant="default">{modeTag}</Badge>
        <Badge variant={live ? 'profit' : 'secondary'}>
          {data.status === 'WAITING'
            ? vi
              ? `Chờ đủ người (${liveParticipants.length}/${data.maxPlayers})`
              : `Waiting (${liveParticipants.length}/${data.maxPlayers})`
            : live
              ? 'LIVE'
              : vi
                ? 'Đã chốt'
                : 'Completed'}
        </Badge>
        {data.title && <span className="truncate text-sm text-fg-muted">{data.title}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-1.5 text-xs sm:gap-2">
          {live && (
            <span className="font-num flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-fg sm:px-2.5">
              <Timer className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />{' '}
              {formatCountdown(remaining)}
            </span>
          )}
          <span className="font-num rounded-md border border-border bg-surface px-2 py-1 text-fg-secondary sm:px-2.5">
            {vi ? 'Vốn' : 'Cap'} {formatCurrency(data.startingCapital)}
          </span>
          <span className="font-num rounded-md border border-border bg-surface px-2 py-1 text-indigo-400 sm:px-2.5">
            {vi ? 'Cược' : 'Stake'} {stake}
          </span>
          <button
            type="button"
            onClick={toggleMute}
            aria-pressed={!muted}
            aria-label={
              muted
                ? vi
                  ? 'Bật âm thanh giao dịch (M)'
                  : 'Unmute trade sounds (M)'
                : vi
                  ? 'Tắt âm thanh giao dịch (M)'
                  : 'Mute trade sounds (M)'
            }
            title={
              muted
                ? vi
                  ? 'Bật âm thanh (M)'
                  : 'Unmute sound (M)'
                : vi
                  ? 'Tắt âm thanh (M)'
                  : 'Mute sound (M)'
            }
            data-testid="solo-sound-toggle"
            style={{ touchAction: 'manipulation' }}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors',
              muted
                ? 'border-border bg-surface text-fg-faint hover:border-border-strong hover:text-fg'
                : 'border-indigo-500/35 bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/15 dark:text-indigo-300',
            )}
          >
            {muted ? (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{muted ? (vi ? 'Tắt tiếng' : 'Muted') : 'SFX'}</span>
          </button>
        </div>
      </div>

      {/* Stacked Event Toast Notifications — permanently mounted live region, clears 2-row mobile topbar */}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-3 top-[116px] z-50 flex w-[calc(100vw-24px)] max-w-sm flex-col gap-2 sm:right-4 md:top-16"
      >
        {toasts.map((toast) => {
          const isErr = toast.variant === 'error' || toast.variant === 'loss';
          const isWin = toast.variant === 'win';
          const isSuccess = toast.variant === 'success';
          return (
            <div
              key={toast.id}
              role={toast.variant === 'error' ? 'alert' : 'status'}
              className={cn(
                'pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-surface/95 px-3.5 py-2.5 text-xs font-medium shadow-float backdrop-blur-md sm:text-[13px]',
                isErr && 'border-rose-500/40 text-rose-600 dark:text-rose-300',
                isSuccess && 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
                isWin && 'border-amber-500/50 text-amber-700 dark:text-amber-300',
                toast.variant === 'info' && 'border-border-strong text-fg',
              )}
            >
              {isErr ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" aria-hidden="true" />
              ) : isWin ? (
                <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden="true" />
              ) : (
                <CheckCircle2
                  className={cn(
                    'mt-0.5 h-4 w-4 shrink-0',
                    isSuccess ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-500 dark:text-indigo-400',
                  )}
                  aria-hidden="true"
                />
              )}
              <span className="flex-1 leading-snug">{toast.message}</span>
              <button
                type="button"
                aria-label={vi ? 'Đóng thông báo' : 'Dismiss notification'}
                onClick={() => dismissToast(toast.id)}
                className="rounded p-0.5 text-fg-muted transition-colors hover:bg-hover hover:text-fg"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      {data.status === 'WAITING' && (
        <Card>
          <CardHeader>
            <CardTitle>
              {vi
                ? `Đang chờ đủ người (${liveParticipants.length}/${data.maxPlayers}) — ${modeTag}`
                : `Waiting for players (${liveParticipants.length}/${data.maxPlayers}) — ${modeTag}`}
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
                        <span className="text-xs text-fg-muted">
                          {vi ? 'Chưa có thành viên' : 'No members yet'}
                        </span>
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
                {vi ? 'Gửi mã' : 'Share code'}{' '}
                <span className="font-num rounded bg-hover px-2 py-0.5 tracking-[0.3em] text-fg">
                  {data.code}
                </span>{' '}
                {vi ? 'cho bạn bè.' : 'with friends.'}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigator.clipboard?.writeText(data.code)}
                >
                  <Copy className="h-3.5 w-3.5" /> {vi ? 'Copy mã phòng' : 'Copy code'}
                </Button>
                {canStartEarly && (
                  <Button size="sm" disabled={busy} onClick={handleStartEarly}>
                    {vi
                      ? `Bắt đầu ngay (${liveParticipants.length} người)`
                      : `Start now (${liveParticipants.length} players)`}
                  </Button>
                )}
                {me.role === 'HOST' && (
                  <Button size="sm" variant="destructive" onClick={handleCancel}>
                    {vi ? 'Huỷ phòng' : 'Cancel room'}
                  </Button>
                )}
              </div>
            ) : (
              <form onSubmit={handleJoin} className="space-y-3">
                {isTeamMode && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-fg-muted">
                      {vi ? 'Chọn đội:' : 'Pick team:'}
                    </span>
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
                    placeholder={vi ? 'Nhập biệt danh' : 'Enter nickname'}
                    className="max-w-xs"
                  />
                  <Button type="submit" disabled={busy}>
                    {liveParticipants.length + 1 >= data.maxPlayers
                      ? vi
                        ? 'Vào kèo & bắt đầu'
                        : 'Join & start'
                      : vi
                        ? 'Vào phòng chờ'
                        : 'Join lobby'}
                  </Button>
                </div>
              </form>
            )}
            <p className="text-xs text-fg-muted">
              {vi
                ? `Mỗi người ${formatCurrency(data.startingCapital)} tiền demo, đánh vàng giá thật trong ${data.durationMinutes} phút. Hết giờ tự đóng hết lệnh, ${isTeamMode ? 'đội nào tổng % ROI cao hơn thắng.' : 'ai % ROI cao hơn thắng.'}`
                : `${formatCurrency(data.startingCapital)} demo capital per player, live gold for ${data.durationMinutes} min. Open trades auto-close at expiry; ${isTeamMode ? 'highest team % ROI wins.' : 'highest % ROI wins.'}`}
            </p>
          </CardContent>
        </Card>
      )}

      {data.status === 'COMPLETED' && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-amber-600 dark:text-amber-300">
          <Trophy className="h-5 w-5 shrink-0 text-amber-500 dark:text-amber-400" />
          {isTeamMode ? (
            data.winnerTeam ? (
              <p>
                <b>{data.winnerTeam === 1 ? 'Team A' : 'Team B'}</b>{' '}
                {vi ? 'thắng kèo' : 'wins'} ({liveTeams[0]?.roiPct.toFixed(2)}% vs{' '}
                {liveTeams[1]?.roiPct.toFixed(2)}%) → <b>+{stake}</b>
              </p>
            ) : (
              <p>{vi ? 'Hoà giữa 2 đội — không ai mất cược.' : 'Team draw — no stake lost.'}</p>
            )
          ) : winner ? (
            <p>
              <b>{winner.displayName}</b> {vi ? 'thắng kèo với ROI' : 'wins with ROI'}{' '}
              <b>
                {winner.roiPct >= 0 ? '+' : ''}
                {winner.roiPct.toFixed(2)}%
              </b>{' '}
              → <b>+{stake}</b>
            </p>
          ) : (
            <p>{vi ? 'Hoà — không ai mất cược.' : 'Draw — no stake lost.'}</p>
          )}
        </div>
      )}

      {live && !me && (
        <p className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5" />{' '}
          {vi
            ? 'Bạn đang xem với tư cách khán giả (lệnh của người chơi được ẩn trong lúc đấu và chỉ mở khi hết giờ).'
            : 'Spectator mode (player positions are hidden during the match and revealed at expiry).'}
        </p>
      )}

      {/* Biểu đồ đa khung + Bảng đặt lệnh riêng của người chơi */}
      {data.status !== 'WAITING' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px] lg:gap-5">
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
            <SoloOrderPanel
              code={code}
              liveTick={activeTick}
              me={me}
              locale={locale}
              buyBtnRef={buyBtnRef}
              sellBtnRef={sellBtnRef}
              onOrderSuccess={handleOrderSuccess}
              onOrderError={handleOrderError}
            />
          ) : (
            <Card className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm">
                  <span>
                    {data.status === 'COMPLETED'
                      ? vi
                        ? 'Tổng kết kèo'
                        : 'Match summary'
                      : vi
                        ? 'Thông tin thị trường'
                        : 'Market info'}
                  </span>
                  <span className="font-num text-base font-bold text-amber-600 dark:text-amber-400">
                    {activeTick.price.toFixed(2)}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="space-y-1.5 rounded-lg border border-border bg-canvas/50 p-3">
                  <div className="flex justify-between">
                    <span className="text-fg-muted">{vi ? 'Trạng thái' : 'Status'}</span>
                    <span className="font-semibold text-fg">
                      {data.status === 'COMPLETED'
                        ? vi
                          ? 'Đã chốt kết quả'
                          : 'Settled'
                        : vi
                          ? 'Đang đấu (Khán giả)'
                          : 'Live (Spectator)'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fg-muted">
                      {vi ? 'Vốn gốc mỗi bên' : 'Starting capital'}
                    </span>
                    <span className="font-num text-fg">{formatCurrency(data.startingCapital)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fg-muted">{vi ? 'Mức cược' : 'Stake'}</span>
                    <span className="font-num font-semibold text-indigo-500 dark:text-indigo-400">
                      {stake}
                    </span>
                  </div>
                  {data.startTime && (
                    <div className="flex justify-between">
                      <span className="text-fg-muted">{vi ? 'Bắt đầu' : 'Started'}</span>
                      <span className="font-num text-fg-secondary">{formatDateTimeInTz(data.startTime)}</span>
                    </div>
                  )}
                  {data.endTime && (
                    <div className="flex justify-between">
                      <span className="text-fg-muted">{vi ? 'Kết thúc' : 'Ended'}</span>
                      <span className="font-num text-fg-secondary">{formatDateTimeInTz(data.endTime)}</span>
                    </div>
                  )}
                  {data.status === 'COMPLETED' && (
                    <div className="flex justify-between border-t border-border pt-2">
                      <span className="text-fg-muted">{vi ? 'Kết quả' : 'Result'}</span>
                      <span className="font-semibold text-amber-600 dark:text-amber-400">
                        {isTeamMode
                          ? data.winnerTeam
                            ? `${data.winnerTeam === 1 ? 'Team A' : 'Team B'} (+${stake})`
                            : vi
                              ? 'Hoà'
                              : 'Draw'
                          : winner
                            ? `${winner.displayName} (+${stake})`
                            : vi
                              ? 'Hoà'
                              : 'Draw'}
                      </span>
                    </div>
                  )}
                </div>
                {data.status === 'COMPLETED' && (
                  <Button size="sm" className="w-full" onClick={() => router.push('/solo')}>
                    {vi ? 'Tạo kèo mới / Tái đấu' : 'New match / Rematch'}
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
              <CardTitle>
                {vi ? `Lệnh của bạn (${me.displayName})` : `Your positions (${me.displayName})`}
              </CardTitle>
              <div className="flex items-center gap-1 rounded-lg border border-border bg-canvas/60 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setOrderTab('OPEN')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                    orderTab === 'OPEN'
                      ? 'bg-indigo-500/20 text-indigo-500 dark:text-indigo-400'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  {vi ? `Đang mở (${myOpenPositions.length})` : `Open (${myOpenPositions.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setOrderTab('CLOSED')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                    orderTab === 'CLOSED'
                      ? 'bg-indigo-500/20 text-indigo-500 dark:text-indigo-400'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  {vi ? `Đã đóng (${myClosedPositions.length})` : `Closed (${myClosedPositions.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setOrderTab('ALL')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                    orderTab === 'ALL'
                      ? 'bg-indigo-500/20 text-indigo-500 dark:text-indigo-400'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  {vi ? `Tất cả (${myPositions.length})` : `All (${myPositions.length})`}
                </button>
              </div>
              <span className="flex items-center gap-1 text-[11px] text-fg-muted">
                <EyeOff className="h-3.5 w-3.5" />{' '}
                {vi
                  ? 'Lệnh đối thủ được ẩn đến khi hết giờ'
                  : 'Opponent positions are hidden until expiry'}
              </span>
            </div>

            {/* 3 nút đóng hàng loạt */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={bulkBusy !== null || closingIds.size > 0 || myProfitOpenCount === 0}
                onClick={() => void handleCloseBulk('PROFIT')}
                style={{ touchAction: 'manipulation' }}
                className="min-h-[36px] border-emerald-500/35 bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400"
              >
                {bulkBusy === 'PROFIT' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {bulkBusy === 'PROFIT'
                  ? vi
                    ? 'Đang chốt...'
                    : 'Closing...'
                  : vi
                    ? `Đóng lãi (${myProfitOpenCount})`
                    : `Close Profit (${myProfitOpenCount})`}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={bulkBusy !== null || closingIds.size > 0 || myLossOpenCount === 0}
                onClick={() => void handleCloseBulk('LOSS')}
                style={{ touchAction: 'manipulation' }}
                className="min-h-[36px] border-rose-500/35 bg-rose-500/15 text-rose-600 hover:bg-rose-500/25 dark:text-rose-400"
              >
                {bulkBusy === 'LOSS' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {bulkBusy === 'LOSS'
                  ? vi
                    ? 'Đang cắt...'
                    : 'Closing...'
                  : vi
                    ? `Đóng lỗ (${myLossOpenCount})`
                    : `Close Loss (${myLossOpenCount})`}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={bulkBusy !== null || closingIds.size > 0 || myOpenPositions.length === 0}
                onClick={() => void handleCloseBulk('ALL')}
                style={{ touchAction: 'manipulation' }}
                className="min-h-[36px]"
              >
                {bulkBusy === 'ALL' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {bulkBusy === 'ALL'
                  ? vi
                    ? 'Đang đóng...'
                    : 'Closing...'
                  : vi
                    ? `Đóng tất cả (${myOpenPositions.length})`
                    : `Close All (${myOpenPositions.length})`}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {/* Mobile Position Cards (< md): 0 horizontal scroll, 1-tap thumb-friendly Close */}
            <div className="space-y-2 md:hidden">
              {visibleMyPositions.map((t) => {
                const isRowClosing = closingIds.has(t.id);
                return (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2.5 rounded-xl border border-border bg-canvas/50 p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-num text-xs">
                        <span
                          className={cn(
                            'rounded px-1.5 py-0.5 text-[10.5px] font-bold',
                            t.side === 'BUY'
                              ? 'bg-emerald-500/15 text-profit'
                              : 'bg-rose-500/15 text-loss',
                          )}
                        >
                          {t.side}
                        </span>
                        <span className="font-semibold text-fg">{Number(t.lots)} lot</span>
                        <span className="text-fg-muted">
                          @ {t.entryPrice}
                          {t.exitPrice ? ` → ${t.exitPrice}` : ''}
                        </span>
                      </div>
                      <p className="truncate font-num text-[11px] text-fg-muted">
                        SL {t.stopLoss ?? '—'} · TP {t.takeProfit ?? '—'}
                      </p>
                      <p className="truncate text-[11px] text-fg-muted">
                        {t.closeTime ? (
                          `${reasonMap[t.closeReason ?? ''] ?? t.closeReason} · ${formatDateTimeInTz(t.closeTime)}`
                        ) : (
                          <span className="text-sky-500 dark:text-sky-400">
                            {vi ? 'Đang mở' : 'Open'}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className={cn('font-num text-sm font-bold', pnlColorClass(t.netPnl))}>
                        {formatCurrency(t.netPnl, 'USD', true)}
                      </span>
                      {!t.closeTime && (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isRowClosing || bulkBusy !== null}
                          onClick={() => void closePosition(t.id)}
                          style={{ touchAction: 'manipulation' }}
                          className="min-h-[40px] min-w-[64px] px-2.5"
                        >
                          {isRowClosing ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              <span className="sr-only">{vi ? 'Đang đóng lệnh' : 'Closing position'}</span>
                            </>
                          ) : vi ? (
                            'Đóng'
                          ) : (
                            'Close'
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="text-fg-muted">
                  <tr>
                    <th className="py-2 font-medium">{vi ? 'Chiều' : 'Side'}</th>
                    <th className="font-medium">Lot</th>
                    <th className="font-medium">{vi ? 'Giá vào' : 'Entry'}</th>
                    <th className="font-medium">SL / TP</th>
                    <th className="font-medium">{vi ? 'Giá ra' : 'Exit'}</th>
                    <th className="font-medium">{vi ? 'Trạng thái' : 'Status'}</th>
                    <th className="text-right font-medium">PnL</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="font-num">
                  {visibleMyPositions.map((t) => {
                    const isRowClosing = closingIds.has(t.id);
                    return (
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
                            `${reasonMap[t.closeReason ?? ''] ?? t.closeReason} · ${formatDateTimeInTz(t.closeTime)}`
                          ) : (
                            <span className="text-sky-500 dark:text-sky-400">
                              {vi ? 'Đang mở' : 'Open'}
                            </span>
                          )}
                        </td>
                        <td className={cn('text-right font-semibold', pnlColorClass(t.netPnl))}>
                          {formatCurrency(t.netPnl, 'USD', true)}
                        </td>
                        <td className="pl-2 text-right">
                          {!t.closeTime && (
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={isRowClosing || bulkBusy !== null}
                              onClick={() => void closePosition(t.id)}
                              className="min-w-[64px]"
                            >
                              {isRowClosing ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  <span className="sr-only">{vi ? 'Đang đóng lệnh' : 'Closing position'}</span>
                                </>
                              ) : vi ? (
                                'Đóng'
                              ) : (
                                'Close'
                              )}
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {visibleMyPositions.length === 0 && (
              <p className="py-4 text-center text-sm text-fg-muted">
                {orderTab === 'OPEN'
                  ? vi
                    ? 'Bạn chưa có lệnh nào đang mở.'
                    : 'No open positions.'
                  : orderTab === 'CLOSED'
                    ? vi
                      ? 'Bạn chưa có lệnh nào đã đóng.'
                      : 'No closed positions.'
                    : vi
                      ? 'Bạn chưa vào lệnh nào trong kèo này.'
                      : 'No positions in this match yet.'}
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
                        <span className="text-xs text-fg-muted">
                          ({tm.members.length} {vi ? 'thành viên' : 'members'})
                        </span>
                      </div>
                      {isLead && (
                        <Badge variant="profit">
                          {data.status === 'COMPLETED' ? 'WINNER' : vi ? 'DẪN' : 'LEAD'}
                        </Badge>
                      )}
                    </div>
                    <div>
                      <p className="font-num text-3xl font-bold" style={{ color: teamColor }}>
                        {tm.roiPct >= 0 ? '+' : ''}
                        {tm.roiPct.toFixed(2)}%
                      </p>
                      <p className="font-num mt-0.5 text-xs text-fg-muted">
                        {vi ? 'Tổng Equity' : 'Total Equity'} {formatCurrency(tm.equity)} ·{' '}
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
                  vi={vi}
                  badge={
                    <div className="flex items-center gap-1.5">
                      {isTeamMode && p.team && (
                        <Badge variant="secondary">{p.team === 1 ? 'Team A' : 'Team B'}</Badge>
                      )}
                      {isLeader ? (
                        <Badge variant="profit">
                          {data.status === 'COMPLETED' ? 'WINNER' : vi ? '#1 DẪN' : '#1 LEAD'}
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
                  ? vi
                    ? `Equity Curve (${liveParticipants.length} người chơi · % ROI)`
                    : `Equity Curve (${liveParticipants.length} players · % ROI)`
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
                  {vi
                    ? `Lịch sử lệnh tất cả người chơi (${liveParticipants.length} người · Đã mở khoá sau trận)`
                    : `All player trade history (${liveParticipants.length} players · Unlocked after match)`}
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="text-fg-muted">
                    <tr>
                      <th className="py-2 font-medium">{vi ? 'Người chơi' : 'Player'}</th>
                      <th className="font-medium">{vi ? 'Chiều' : 'Side'}</th>
                      <th className="font-medium">Lot</th>
                      <th className="font-medium">{vi ? 'Vào' : 'Entry'}</th>
                      <th className="font-medium">SL / TP</th>
                      <th className="font-medium">{vi ? 'Ra' : 'Exit'}</th>
                      <th className="font-medium">{vi ? 'Trạng thái' : 'Status'}</th>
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
                              ? `${reasonMap[t.closeReason ?? ''] ?? t.closeReason} · ${formatDateTimeInTz(t.closeTime)}`
                              : vi
                                ? 'Đang mở'
                                : 'Open'}
                          </td>
                          <td className={cn('text-right font-semibold', pnlColorClass(t.netPnl))}>
                            {formatCurrency(t.netPnl, 'USD', true)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {liveParticipants.every((p) => p.positions.length === 0) && (
                  <p className="py-4 text-center text-sm text-fg-muted">
                    {vi ? 'Không có lệnh nào trong kèo.' : 'No trades in this match.'}
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
