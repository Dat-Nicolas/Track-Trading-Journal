'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowUpRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  Languages,
  Lock,
  Moon,
  Send,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import type { CalendarDaySummary } from '@trackdailytrade/shared';
import { formatMonthParam, PnlCalendarCard } from '@/components/calendar/pnl-calendar-card';
import { EquityCurveChart } from '@/components/charts/equity-curve-chart';
import { Badge } from '@/components/ui/badge';
import { BrandLogo } from '@/components/ui/brand-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  api,
  PublicApiError,
  type PublicTrackRecordOverviewDto,
  type PublicTrackRecordTradeDto,
} from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { COMMUNITY_CONFIG } from '@/lib/community.config';
import {
  formatCurrency,
  formatDateTimeInTz,
  formatDuration,
  getShortTimezoneLabel,
  pnlColorClass,
} from '@/lib/format';
import { usePreferences } from '@/lib/preferences-context';

const PUBLIC_TIMEZONE = 'Asia/Ho_Chi_Minh';

export default function PublicTrackRecordPage() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === 'string' ? params.slug : '';

  const { user } = useAuth();
  const { theme, toggleTheme, locale, toggleLocale, t } = usePreferences();
  const pt = t.publicTrackRecord;

  const [data, setData] = React.useState<PublicTrackRecordOverviewDto | null>(null);
  const [loadingOverview, setLoadingOverview] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [cursor, setCursor] = React.useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [calendarDays, setCalendarDays] = React.useState<CalendarDaySummary[]>([]);
  const [loadingCalendar, setLoadingCalendar] = React.useState(true);
  const [calendarError, setCalendarError] = React.useState<string | null>(null);

  const [selectedDate, setSelectedDate] = React.useState<string | null>(null);
  const [trades, setTrades] = React.useState<PublicTrackRecordTradeDto[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [totalTradesCount, setTotalTradesCount] = React.useState(0);
  const [loadingTrades, setLoadingTrades] = React.useState(true);
  const [tradesError, setTradesError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setSelectedDate(null);
    setPage(1);
  }, [slug]);

  const monthStr = formatMonthParam(cursor);
  const displayTz = data?.account.displayTimezone || PUBLIC_TIMEZONE;
  const shortTz = getShortTimezoneLabel(displayTz);
  const currency = data?.account.currency || 'USD';

  React.useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    async function loadOverview() {
      setLoadingOverview(true);
      setNotFound(false);
      setErrorMsg(null);
      try {
        const res = await api.getPublicTrackRecordOverview(slug, { timezone: PUBLIC_TIMEZONE });
        if (!cancelled) setData(res);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof PublicApiError && err.status === 404) {
          setNotFound(true);
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load track record');
        }
      } finally {
        if (!cancelled) setLoadingOverview(false);
      }
    }
    void loadOverview();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  React.useEffect(() => {
    if (!slug || notFound) return;
    let cancelled = false;
    async function loadCalendar() {
      setLoadingCalendar(true);
      setCalendarError(null);
      try {
        const res = await api.getPublicTrackRecordCalendar(slug, {
          month: monthStr,
          timezone: PUBLIC_TIMEZONE,
        });
        if (!cancelled) setCalendarDays(res);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof PublicApiError && err.status === 404) {
          setNotFound(true);
        } else {
          setCalendarDays([]);
          setCalendarError(err instanceof Error ? err.message : 'Failed to load calendar');
        }
      } finally {
        if (!cancelled) setLoadingCalendar(false);
      }
    }
    void loadCalendar();
    return () => {
      cancelled = true;
    };
  }, [slug, monthStr, notFound]);

  React.useEffect(() => {
    if (!slug || notFound) return;
    let cancelled = false;
    async function loadTrades() {
      setLoadingTrades(true);
      setTradesError(null);
      try {
        // Explicit UTC+7 day boundaries so a trade closed at 17:15Z (00:15+07:00 next day)
        // matches 100% between Calendar cells and the filtered Trades list below.
        const from = selectedDate ? `${selectedDate}T00:00:00+07:00` : undefined;
        const to = selectedDate ? `${selectedDate}T23:59:59.999+07:00` : undefined;
        const res = await api.getPublicTrackRecordTrades(slug, {
          page,
          limit: 25,
          from,
          to,
        });
        if (!cancelled) {
          setTrades(res.items);
          setTotalTradesCount(res.pagination.total);
          setTotalPages(Math.max(1, res.pagination.totalPages));
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof PublicApiError && err.status === 404) {
          setNotFound(true);
        } else {
          setTrades([]);
          setTradesError(err instanceof Error ? err.message : 'Failed to load trades');
        }
      } finally {
        if (!cancelled) setLoadingTrades(false);
      }
    }
    void loadTrades();
    return () => {
      cancelled = true;
    };
  }, [slug, page, selectedDate, notFound]);

  const handleSelectDate = (dateKey: string) => {
    setSelectedDate((prev) => (prev === dateKey ? null : dateKey));
    setPage(1);
  };

  const overview = data?.overview;
  const roiPct = React.useMemo(() => {
    if (!overview) return 0;
    const start = Number(overview.startingEquity);
    const net = Number(overview.netPnl);
    if (!Number.isFinite(start) || start <= 0) return 0;
    return (net / start) * 100;
  }, [overview]);

  const pfDisplay = React.useMemo(() => {
    if (!overview) return '0.00';
    if (overview.profitFactor !== null) return overview.profitFactor.toFixed(2);
    return Number(overview.grossProfit) > 0 ? '∞' : '0.00';
  }, [overview]);

  return (
    <div className="min-h-screen overflow-x-clip bg-canvas text-fg">
      {/* Standalone Public Read-Only Header (zero account switcher / import / sync / edit controls) */}
      <header className="sticky top-0 z-30 border-b border-border bg-topbar/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-2 px-3 sm:px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo className="h-8 w-8 shrink-0 rounded-lg" />
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold tracking-tight text-fg">
                Omni Calendar
              </p>
              <p className="truncate text-[10.5px] text-fg-muted">Live Track Record</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <a
              href={COMMUNITY_CONFIG.telegramCommunityUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={t.community.sidebarTooltip}
              data-testid="track-record-header-community-link"
              className="group inline-flex h-9 items-center gap-1.5 rounded-md border border-sky-500/35 bg-sky-500/10 px-2.5 text-xs font-semibold text-fg transition-colors hover:border-sky-500/55 hover:bg-sky-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50 md:h-8"
            >
              <Send className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>{t.community.mobileBtn}</span>
              <ArrowUpRight
                className="h-3 w-3 shrink-0 text-sky-600 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 dark:text-sky-400"
                aria-hidden="true"
              />
            </a>

            <Button
              type="button"
              size="icon"
              variant="secondary"
              onClick={toggleTheme}
              title={theme === 'dark' ? t.topbar.switchToLight : t.topbar.switchToDark}
              aria-label={theme === 'dark' ? t.topbar.switchToLight : t.topbar.switchToDark}
              data-testid="theme-toggle-btn"
              className="h-9 w-9 md:h-8 md:w-8"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
              )}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={toggleLocale}
              title={locale === 'vi' ? t.topbar.switchToEn : t.topbar.switchToVi}
              aria-label={locale === 'vi' ? t.topbar.switchToEn : t.topbar.switchToVi}
              data-testid="locale-toggle-btn"
              className="h-9 gap-1 px-2 md:h-8"
            >
              <Languages className="h-3.5 w-3.5 text-fg-muted" />
              <span className="font-num text-[11px] font-semibold uppercase text-fg">{locale}</span>
            </Button>

            <Link
              href={user ? '/' : '/login'}
              className="hidden h-8 items-center rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-fg sm:inline-flex"
            >
              {user ? pt.dashboardBtn : pt.signInBtn}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1280px] space-y-5 px-3 py-4 pb-12 sm:px-4 md:py-6 lg:px-6">
        {notFound ? (
          <Card className="mx-auto max-w-lg">
            <CardContent className="flex flex-col items-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border-strong bg-subtle text-fg-muted">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-base font-semibold text-fg">{pt.notFoundTitle}</h1>
              <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">{pt.notFoundDesc}</p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <a
                  href={COMMUNITY_CONFIG.telegramCommunityUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group inline-flex h-8 items-center gap-1.5 rounded-md bg-sky-500 px-3 text-xs font-semibold text-white shadow-card transition-colors hover:bg-sky-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  {pt.joinVipCta}
                  <ArrowUpRight
                    className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </a>
                <Link
                  href={user ? '/' : '/login'}
                  className="inline-flex h-8 items-center rounded-md border border-border bg-elevated px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-fg"
                >
                  {user ? pt.dashboardBtn : pt.signInBtn}
                </Link>
              </div>
            </CardContent>
          </Card>
        ) : errorMsg ? (
          <Card className="mx-auto max-w-lg">
            <CardContent className="py-10 text-center text-sm text-loss">{errorMsg}</CardContent>
          </Card>
        ) : (
          <>
            {/* Hero Header */}
            <section className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-4 shadow-card md:flex-row md:items-center md:p-5">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="default" data-testid="paper-demo-badge" className="gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{pt.badge}</span>
                  </Badge>
                </div>

                {loadingOverview ? (
                  <Skeleton className="h-7 w-60" />
                ) : (
                  <h1 className="truncate text-xl font-bold tracking-tight text-fg md:text-2xl">
                    {data?.account.name}
                  </h1>
                )}

                <div className="font-num flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-fg-muted">
                  <span>
                    {pt.initialCapital}:{' '}
                    <strong className="text-fg">
                      {data ? formatCurrency(data.account.initialBalance, currency) : '—'}
                    </strong>
                  </span>
                  <span className="text-fg-faint">·</span>
                  <span>{shortTz}</span>
                  {data?.account.broker && (
                    <>
                      <span className="text-fg-faint">·</span>
                      <span>{data.account.broker}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="shrink-0">
                <a
                  href={COMMUNITY_CONFIG.telegramCommunityUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="track-record-community-cta"
                  className="group inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-white shadow-card transition-colors hover:bg-sky-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50 sm:w-auto"
                >
                  <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{pt.joinVipCta}</span>
                  <ArrowUpRight
                    className="h-4 w-4 shrink-0 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </a>
              </div>
            </section>

            {/* 4-Card KPI Strip (2x2 on 393px iPhone, 4-col on desktop) */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">
                    Net PnL
                  </p>
                  {loadingOverview || !overview ? (
                    <Skeleton className="mt-2 h-7 w-28" />
                  ) : (
                    <>
                      <p
                        className={`font-num mt-1.5 text-lg font-bold tracking-tight sm:text-xl ${pnlColorClass(overview.netPnl)}`}
                      >
                        {formatCurrency(overview.netPnl, currency, true)}
                      </p>
                      <p className={`font-num mt-1 text-xs ${pnlColorClass(roiPct)}`}>
                        {roiPct >= 0 ? '+' : ''}
                        {roiPct.toFixed(2)}% ROI
                      </p>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">
                    Win Rate
                  </p>
                  {loadingOverview || !overview ? (
                    <Skeleton className="mt-2 h-7 w-20" />
                  ) : (
                    <>
                      <p className="font-num mt-1.5 text-lg font-bold tracking-tight text-fg sm:text-xl">
                        {overview.winRate.toFixed(1)}%
                      </p>
                      <p className="font-num mt-1 text-xs text-fg-muted">
                        {overview.totalTrades} {t.common.tradesCount} ({overview.winCount}W /{' '}
                        {overview.lossCount}L)
                      </p>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">
                    Profit Factor
                  </p>
                  {loadingOverview || !overview ? (
                    <Skeleton className="mt-2 h-7 w-20" />
                  ) : (
                    <>
                      <p className="font-num mt-1.5 text-lg font-bold tracking-tight text-fg sm:text-xl">
                        {pfDisplay}
                      </p>
                      <p
                        className={`font-num mt-1 text-xs ${
                          overview.expectancyR != null
                            ? pnlColorClass(overview.expectancyR)
                            : 'text-fg-muted'
                        }`}
                      >
                        Avg R:{' '}
                        {overview.expectancyR != null
                          ? `${overview.expectancyR >= 0 ? '+' : ''}${overview.expectancyR.toFixed(2)}R`
                          : '—'}
                      </p>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">
                    {pt.currentEquity}
                  </p>
                  {loadingOverview || !overview ? (
                    <Skeleton className="mt-2 h-7 w-28" />
                  ) : (
                    <>
                      <p className="font-num mt-1.5 text-lg font-bold tracking-tight text-fg sm:text-xl">
                        {formatCurrency(overview.endingEquity, currency)}
                      </p>
                      <p className="font-num mt-1 text-xs text-loss">
                        DD: -{formatCurrency(overview.maxDrawdownUsd, currency)} (
                        {overview.maxDrawdownPct.toFixed(2)}%)
                      </p>
                    </>
                  )}
                </CardContent>
              </Card>
            </section>

            {/* Equity Curve (Reused directly in readOnly mode) */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base text-fg">{pt.equityTitle}</CardTitle>
                <CardDescription>{pt.equitySubtitle}</CardDescription>
              </CardHeader>
              <CardContent>
                <EquityCurveChart
                  startingEquity={data?.equityCurve.startingEquity ?? '10000.00'}
                  points={data?.equityCurve.points ?? []}
                  currency={currency}
                  timezone={displayTz}
                  loading={loadingOverview}
                  readOnly
                />
              </CardContent>
            </Card>

            {/* Daily PnL Calendar (UTC+7) — Shared PnlCalendarCard */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-fg">
                    {pt.calendarTitle} ({shortTz})
                  </h2>
                  <p className="mt-0.5 text-xs text-fg-muted">{pt.calendarHint}</p>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    aria-label={t.calendar.prevMonth}
                    onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() - 1, 1))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const now = new Date();
                      setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                    }}
                  >
                    {t.calendar.thisMonth}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    aria-label={t.calendar.nextMonth}
                    onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() + 1, 1))}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {calendarError && (
                <div className="rounded-lg border border-[var(--loss-border)] bg-[var(--loss-bg)] px-3 py-2 text-xs text-loss">
                  {calendarError}
                </div>
              )}

              <PnlCalendarCard
                cursor={cursor}
                days={calendarDays}
                loading={loadingCalendar}
                currency={currency}
                selectedDate={selectedDate}
                onSelectDate={handleSelectDate}
              />
            </section>

            {/* Read-Only Closed Trades List */}
            <Card className="overflow-hidden">
              <CardHeader className="flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base text-fg">{pt.tradesTitle}</CardTitle>
                  <CardDescription>{pt.tradesSubtitle}</CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedDate && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setSelectedDate(null);
                        setPage(1);
                      }}
                      className="h-7 gap-1.5 px-2.5 text-xs"
                    >
                      <span className="font-num">
                        {pt.filteredByDate}: {selectedDate}
                      </span>
                      <X className="h-3 w-3" aria-hidden="true" />
                    </Button>
                  )}
                  <Badge variant="secondary" className="font-num">
                    {totalTradesCount} {t.common.tradesCount}
                  </Badge>
                </div>
              </CardHeader>

              {tradesError && (
                <div className="mx-4 mt-3 rounded-lg border border-[var(--loss-border)] bg-[var(--loss-bg)] px-3 py-2 text-xs text-loss">
                  {tradesError}
                </div>
              )}

              {/* Mobile Trade Cards (< md) */}
              <div className="block md:hidden" data-testid="public-mobile-trades">
                {loadingTrades ? (
                  <div className="divide-y divide-border">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="space-y-2 p-3.5">
                        <div className="flex items-center justify-between">
                          <Skeleton className="h-5 w-28" />
                          <Skeleton className="h-5 w-20" />
                        </div>
                        <Skeleton className="h-4 w-44" />
                      </div>
                    ))}
                  </div>
                ) : trades.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-fg-muted">
                    {pt.emptyTrades}
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {trades.map((trade, idx) => (
                      <div
                        key={`${trade.closeTime}-${trade.openTime}-${trade.symbol}-${idx}`}
                        className="p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-num truncate text-[15px] font-bold text-fg">
                              {trade.symbol}
                            </span>
                            <Badge variant={trade.direction === 'BUY' ? 'profit' : 'loss'}>
                              {trade.direction}
                            </Badge>
                          </div>
                          <div className="shrink-0 text-right">
                            <p
                              className={`font-num text-[15px] font-bold leading-tight ${pnlColorClass(trade.netPnl)}`}
                            >
                              {formatCurrency(trade.netPnl, trade.accountCurrency, true)}
                            </p>
                            <p
                              className={`font-num mt-0.5 text-[11px] font-medium ${
                                trade.rMultiple ? pnlColorClass(trade.rMultiple) : 'text-fg-faint'
                              }`}
                            >
                              {trade.rMultiple
                                ? `${Number(trade.rMultiple) >= 0 ? '+' : ''}${Number(trade.rMultiple).toFixed(2)}R`
                                : '—'}
                            </p>
                          </div>
                        </div>

                        <div className="font-num mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-fg-muted">
                          <span>
                            {trade.openPrice} <span className="text-fg-faint">→</span>{' '}
                            <span className="text-fg-secondary">{trade.closePrice}</span>
                          </span>
                          <span className="text-fg-faint">·</span>
                          <span className="text-fg-secondary">{trade.volume} lot</span>
                          <span className="text-fg-faint">·</span>
                          <span>{formatDuration(trade.holdingSeconds)}</span>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="font-num text-[11px] text-fg-muted">
                            {formatDateTimeInTz(trade.closeTime, displayTz)} ({shortTz})
                          </span>
                          {trade.source === 'PAPER_WEBHOOK' && (
                            <Badge variant="outline" className="gap-1 text-[10px]">
                              <Bot className="h-3 w-3" aria-hidden="true" />
                              {pt.sourcePaperBot}
                            </Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Desktop Read-Only Table (>= md) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-border bg-elevated text-[11.5px] font-medium text-fg-muted">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-3">
                        {t.trades.colCloseTime} ({shortTz})
                      </th>
                      <th className="whitespace-nowrap px-3 py-3">Symbol</th>
                      <th className="whitespace-nowrap px-3 py-3">{t.trades.colSide}</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">Volume</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">Entry → Exit</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">{t.trades.colHold}</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">Net PnL</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right">R-Multiple</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loadingTrades ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i}>
                          <td colSpan={9} className="px-4 py-3">
                            <Skeleton className="h-5 w-full" />
                          </td>
                        </tr>
                      ))
                    ) : trades.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-xs text-fg-muted">
                          {pt.emptyTrades}
                        </td>
                      </tr>
                    ) : (
                      trades.map((trade, idx) => (
                        <tr
                          key={`${trade.closeTime}-${trade.openTime}-${trade.symbol}-${idx}`}
                          className="transition-colors hover:bg-hover/40"
                        >
                          <td className="font-num whitespace-nowrap px-4 py-3 text-xs text-fg-secondary">
                            {formatDateTimeInTz(trade.closeTime, displayTz)}
                          </td>
                          <td className="font-num whitespace-nowrap px-3 py-3 font-semibold text-fg">
                            {trade.symbol}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <Badge variant={trade.direction === 'BUY' ? 'profit' : 'loss'}>
                              {trade.direction}
                            </Badge>
                          </td>
                          <td className="font-num whitespace-nowrap px-3 py-3 text-right text-fg-secondary">
                            {trade.volume}
                          </td>
                          <td className="font-num whitespace-nowrap px-3 py-3 text-right text-xs text-fg-muted">
                            {trade.openPrice} →{' '}
                            <span className="text-fg-secondary">{trade.closePrice}</span>
                          </td>
                          <td className="font-num whitespace-nowrap px-3 py-3 text-right text-xs text-fg-muted">
                            {formatDuration(trade.holdingSeconds)}
                          </td>
                          <td
                            className={`font-num whitespace-nowrap px-3 py-3 text-right font-semibold ${pnlColorClass(trade.netPnl)}`}
                          >
                            {formatCurrency(trade.netPnl, trade.accountCurrency, true)}
                          </td>
                          <td
                            className={`font-num whitespace-nowrap px-3 py-3 text-right text-xs font-medium ${
                              trade.rMultiple ? pnlColorClass(trade.rMultiple) : 'text-fg-faint'
                            }`}
                          >
                            {trade.rMultiple
                              ? `${Number(trade.rMultiple) >= 0 ? '+' : ''}${Number(trade.rMultiple).toFixed(2)}R`
                              : '—'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <Badge variant="outline" className="gap-1 text-[10.5px]">
                              <Bot className="h-3 w-3" aria-hidden="true" />
                              {trade.source === 'PAPER_WEBHOOK' ? pt.sourcePaperBot : trade.source}
                            </Badge>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination Footer */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border bg-elevated/50 px-4 py-3 text-xs text-fg-muted">
                  <span className="font-num">
                    {page} / {totalPages}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      aria-label={t.common.prev}
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      aria-label={t.common.next}
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
