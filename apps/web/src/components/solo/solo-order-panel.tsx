'use client';

import * as React from 'react';
import { AlertTriangle, Loader2, Minus, Plus, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, type SoloParticipantDto, type SoloScoreboardDto } from '@/lib/api';
import { formatCurrency, pnlColorClass } from '@/lib/format';
import { type Locale } from '@/lib/i18n';
import {
  SOLO_LOT_PRESETS,
  SOLO_SLTP_DISTANCES,
  evaluateSoloOrder,
  stepSoloLots,
  type SlTpMode,
  type SoloOrderErrorCode,
} from '@/lib/solo-order.util';
import { cn } from '@/lib/utils';

export interface SoloLiveTick {
  price: number;
  bid: number;
  ask: number;
  dir: 'up' | 'down' | 'flat';
  ts: number;
}

export interface SoloOrderPanelProps {
  code: string;
  liveTick: SoloLiveTick;
  me: SoloParticipantDto;
  locale: Locale;
  buyBtnRef: React.RefObject<HTMLButtonElement | null>;
  sellBtnRef: React.RefObject<HTMLButtonElement | null>;
  onOrderSuccess: (
    res: SoloScoreboardDto,
    meta: { side: 'BUY' | 'SELL'; lots: string; price: number },
  ) => void;
  onOrderError: (message: string) => void;
}

function getErrorCopy(code: SoloOrderErrorCode | null, locale: Locale, price: number): string | null {
  if (!code) return null;
  const vi = locale === 'vi';
  switch (code) {
    case 'INVALID_LOTS':
      return vi ? 'Khối lượng hợp lệ từ 0.01 đến 100 lot.' : 'Volume must be between 0.01 and 100 lots.';
    case 'INVALID_SL_DISTANCE':
      return vi ? 'Khoảng cách SL phải > 0 và nhỏ hơn giá hiện tại.' : 'SL offset must be > 0 and below price.';
    case 'INVALID_TP_DISTANCE':
      return vi ? 'Khoảng cách TP phải > 0 và nhỏ hơn giá hiện tại.' : 'TP offset must be > 0 and below price.';
    case 'INVALID_SL_PRICE':
      return vi ? `Giá SL không hợp lệ so với ${price.toFixed(2)}.` : `Invalid SL price vs ${price.toFixed(2)}.`;
    case 'INVALID_TP_PRICE':
      return vi ? `Giá TP không hợp lệ so với ${price.toFixed(2)}.` : `Invalid TP price vs ${price.toFixed(2)}.`;
    case 'PRICE_CONFLICT':
      return vi
        ? `SL/TP xung đột chiều so với giá hiện tại (${price.toFixed(2)}).`
        : `SL/TP direction conflicts with current price (${price.toFixed(2)}).`;
    case 'INSUFFICIENT_MARGIN':
      return null; // rendered in dedicated margin banner
  }
}

export function SoloOrderPanel({
  code,
  liveTick,
  me,
  locale,
  buyBtnRef,
  sellBtnRef,
  onOrderSuccess,
  onOrderError,
}: SoloOrderPanelProps) {
  const vi = locale === 'vi';
  const [lots, setLots] = React.useState('0.10');
  const [slTpMode, setSlTpMode] = React.useState<SlTpMode>('DISTANCE');
  const [slInput, setSlInput] = React.useState('');
  const [tpInput, setTpInput] = React.useState('');
  const [submittingSide, setSubmittingSide] = React.useState<'BUY' | 'SELL' | null>(null);
  const submittingRef = React.useRef(false);

  // Subtle tick flash trigger (uses overlay span key so button DOM never remounts & keeps focus)
  const prevPriceRef = React.useRef<number>(liveTick.price);
  const [flash, setFlash] = React.useState<{ dir: 'up' | 'down'; seq: number } | null>(null);
  React.useEffect(() => {
    if (liveTick.price !== prevPriceRef.current) {
      const dir = liveTick.price > prevPriceRef.current ? 'up' : 'down';
      prevPriceRef.current = liveTick.price;
      setFlash((prev) => ({ dir, seq: (prev?.seq ?? 0) + 1 }));
    }
  }, [liveTick.price]);

  // Mobile sticky quick-bar shows only when main BUY/SELL buttons scroll out of viewport
  const actionRowRef = React.useRef<HTMLDivElement | null>(null);
  const [actionRowVisible, setActionRowVisible] = React.useState(true);
  React.useEffect(() => {
    const el = actionRowRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => setActionRowVisible(entry.isIntersecting),
      { threshold: 0.15, rootMargin: '-110px 0px -60px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const freeMarginNum = Number(me.freeMargin);
  const evalResult = React.useMemo(
    () =>
      evaluateSoloOrder({
        lotsInput: lots,
        slInput,
        tpInput,
        mode: slTpMode,
        price: liveTick.price,
        freeMargin: Number.isFinite(freeMarginNum) ? freeMarginNum : 0,
      }),
    [lots, slInput, tpInput, slTpMode, liveTick.price, freeMarginNum],
  );

  const handleModeChange = (nextMode: SlTpMode) => {
    if (nextMode === slTpMode) return;
    setSlTpMode(nextMode);
    setSlInput('');
    setTpInput('');
  };

  const toggleDistanceChip = (
    setter: React.Dispatch<React.SetStateAction<string>>,
    current: string,
    dist: number,
  ) => {
    const next = String(dist);
    setter(current.trim() === next ? '' : next);
  };

  async function send(side: 'BUY' | 'SELL') {
    if (submittingRef.current) return;
    const payload = side === 'BUY' ? evalResult.buyPayload : evalResult.sellPayload;
    if (!payload) return;

    const existingIds = new Set(me.positions.map((p) => p.id));
    submittingRef.current = true;
    setSubmittingSide(side);
    try {
      const res = await api.soloOrder(code, payload);
      const created = res.participants
        .find((p) => p.id === res.youId)
        ?.positions.find((p) => !existingIds.has(p.id));
      const fillPrice = created ? Number(created.entryPrice) : Number(res.price) || liveTick.price;
      onOrderSuccess(res, { side, lots: payload.lots, price: fillPrice });
      // Absolute price resets after fill; Distance presets stay sticky for fast repeat scalping
      if (slTpMode === 'PRICE') {
        setSlInput('');
        setTpInput('');
      }
    } catch (e) {
      onOrderError((e as Error).message);
    } finally {
      submittingRef.current = false;
      setSubmittingSide(null);
    }
  }

  const busy = submittingSide !== null;
  const sellDisabled = busy || !evalResult.canSell;
  const buyDisabled = busy || !evalResult.canBuy;
  const inlineErrorCopy = getErrorCopy(
    !evalResult.lotsValid ? 'INVALID_LOTS' : evalResult.slTpError,
    locale,
    liveTick.price,
  );
  const flashClass =
    flash?.dir === 'up' ? 'solo-flash-up' : flash?.dir === 'down' ? 'solo-flash-down' : '';

  const marginBarColor =
    evalResult.insufficientMargin || evalResult.marginUsagePct >= 90
      ? 'bg-rose-500'
      : evalResult.marginUsagePct >= 65
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const hasRiskPreview = evalResult.estRiskUsd !== null || evalResult.estRewardUsd !== null;

  return (
    <>
      <Card>
        <CardHeader className="pb-2.5">
          <CardTitle className="flex items-center justify-between gap-2">
            <span className="text-sm">{vi ? 'Đặt lệnh XAU/USD' : 'Order XAU/USD'}</span>
            <span
              className={cn(
                'relative inline-flex items-center rounded-md px-2 py-0.5 font-num text-base font-bold transition-colors duration-150',
                liveTick.dir === 'up'
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : liveTick.dir === 'down'
                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
              )}
            >
              {flash && (
                <span
                  key={flash.seq}
                  aria-hidden="true"
                  className={cn('pointer-events-none absolute inset-0 rounded-md', flashClass)}
                />
              )}
              {liveTick.price.toFixed(2)}
            </span>
          </CardTitle>
        </CardHeader>

        <CardContent className="space-y-3">
          {/* 1. Volume Stepper + Presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="solo-lot-input" className="font-medium text-fg-muted">
                {vi ? 'Khối lượng (lot)' : 'Volume (lots)'}
              </label>
              <span className="font-num text-[11px] text-fg-faint">1 lot = 100 oz</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={vi ? 'Giảm 0.01 lot' : 'Decrease 0.01 lot'}
                disabled={busy || (evalResult.lotsValid && evalResult.lots <= 0.01)}
                onClick={() => setLots((cur) => stepSoloLots(cur, -0.01))}
                style={{ touchAction: 'manipulation' }}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-elevated text-fg-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-fg active:scale-95 disabled:pointer-events-none disabled:opacity-40 md:h-9 md:w-9"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <Input
                id="solo-lot-input"
                inputMode="decimal"
                value={lots}
                onChange={(e) => setLots(e.target.value)}
                aria-invalid={!evalResult.lotsValid}
                className="h-10 text-center font-num font-semibold md:h-9"
              />
              <button
                type="button"
                aria-label={vi ? 'Tăng 0.01 lot' : 'Increase 0.01 lot'}
                disabled={busy || (evalResult.lotsValid && evalResult.lots >= 100)}
                onClick={() => setLots((cur) => stepSoloLots(cur, 0.01))}
                style={{ touchAction: 'manipulation' }}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-elevated text-fg-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-fg active:scale-95 disabled:pointer-events-none disabled:opacity-40 md:h-9 md:w-9"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {SOLO_LOT_PRESETS.map((preset) => {
                const active = evalResult.lotsValid && evalResult.normalizedLots === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLots(preset)}
                    style={{ touchAction: 'manipulation' }}
                    className={cn(
                      'font-num h-8 rounded-md border text-xs font-medium transition-colors md:h-7 md:text-[11.5px]',
                      active
                        ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                        : 'border-border bg-canvas/40 text-fg-muted hover:border-border-strong hover:text-fg',
                    )}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Margin Meter + Free Margin Guard */}
          <div className="space-y-1.5 rounded-lg border border-border bg-canvas/50 px-2.5 py-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11.5px]">
              <span className="text-fg-muted">
                {vi ? 'Ký quỹ' : 'Margin'}{' '}
                <strong className="font-num font-semibold text-fg">
                  {formatCurrency(evalResult.requiredMargin)}
                </strong>
              </span>
              <span
                className={cn(
                  'font-num',
                  evalResult.insufficientMargin ? 'font-semibold text-loss' : 'text-fg-muted',
                )}
              >
                {vi ? 'Trống' : 'Free'} {formatCurrency(Math.max(0, evalResult.freeMargin))} · 1:100
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-hover">
              <div
                className={cn('h-full rounded-full transition-all duration-150', marginBarColor)}
                style={{ width: `${evalResult.marginUsagePct}%` }}
              />
            </div>
            {evalResult.insufficientMargin && (
              <p
                role="alert"
                className="flex items-center gap-1.5 pt-0.5 text-[11.5px] font-medium text-loss"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {vi
                    ? `Không đủ ký quỹ (thiếu ${formatCurrency(evalResult.marginShortfall)})`
                    : `Insufficient margin (short ${formatCurrency(evalResult.marginShortfall)})`}
                </span>
              </p>
            )}
          </div>

          {/* 3. SL / TP Dual Mode (Distance $ vs Absolute Price) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-fg-muted">SL / TP</span>
              <div
                role="group"
                aria-label={vi ? 'Chế độ nhập SL/TP' : 'SL/TP input mode'}
                className="inline-flex rounded-md border border-border bg-canvas/60 p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  aria-pressed={slTpMode === 'DISTANCE'}
                  onClick={() => handleModeChange('DISTANCE')}
                  className={cn(
                    'rounded px-2 py-0.5 font-medium transition-colors',
                    slTpMode === 'DISTANCE'
                      ? 'bg-indigo-500 text-white shadow-sm'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  {vi ? 'Theo $' : 'Offset $'}
                </button>
                <button
                  type="button"
                  aria-pressed={slTpMode === 'PRICE'}
                  onClick={() => handleModeChange('PRICE')}
                  className={cn(
                    'rounded px-2 py-0.5 font-medium transition-colors',
                    slTpMode === 'PRICE'
                      ? 'bg-indigo-500 text-white shadow-sm'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  {vi ? 'Mức giá' : 'Price'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {/* Stop Loss */}
              <div className="space-y-1">
                <label htmlFor="solo-sl-input" className="block text-[11.5px] text-fg-muted">
                  {slTpMode === 'DISTANCE' ? 'SL ($)' : 'Stop Loss'}
                </label>
                <div className="relative">
                  <Input
                    id="solo-sl-input"
                    inputMode="decimal"
                    value={slInput}
                    onChange={(e) => setSlInput(e.target.value)}
                    aria-invalid={evalResult.slInvalid}
                    placeholder={
                      slTpMode === 'DISTANCE' ? (vi ? 'VD: 5' : 'e.g. 5') : vi ? 'Tuỳ chọn' : 'Optional'
                    }
                    className="h-9 pr-7 font-num"
                  />
                  {slInput && (
                    <button
                      type="button"
                      aria-label={vi ? 'Xoá Stop Loss' : 'Clear Stop Loss'}
                      onClick={() => setSlInput('')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-fg-faint hover:bg-hover hover:text-fg"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                {slTpMode === 'DISTANCE' && (
                  <div className="grid grid-cols-3 gap-1">
                    {SOLO_SLTP_DISTANCES.map((dist) => {
                      const active = slInput.trim() === String(dist);
                      return (
                        <button
                          key={dist}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleDistanceChip(setSlInput, slInput, dist)}
                          style={{ touchAction: 'manipulation' }}
                          className={cn(
                            'font-num h-7 rounded border text-[11px] font-medium transition-colors',
                            active
                              ? 'border-rose-500/60 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                              : 'border-border text-fg-muted hover:border-border-strong hover:text-fg',
                          )}
                        >
                          ${dist}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Take Profit */}
              <div className="space-y-1">
                <label htmlFor="solo-tp-input" className="block text-[11.5px] text-fg-muted">
                  {slTpMode === 'DISTANCE' ? 'TP ($)' : 'Take Profit'}
                </label>
                <div className="relative">
                  <Input
                    id="solo-tp-input"
                    inputMode="decimal"
                    value={tpInput}
                    onChange={(e) => setTpInput(e.target.value)}
                    aria-invalid={evalResult.tpInvalid}
                    placeholder={
                      slTpMode === 'DISTANCE'
                        ? vi
                          ? 'VD: 10'
                          : 'e.g. 10'
                        : vi
                          ? 'Tuỳ chọn'
                          : 'Optional'
                    }
                    className="h-9 pr-7 font-num"
                  />
                  {tpInput && (
                    <button
                      type="button"
                      aria-label={vi ? 'Xoá Take Profit' : 'Clear Take Profit'}
                      onClick={() => setTpInput('')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-fg-faint hover:bg-hover hover:text-fg"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                {slTpMode === 'DISTANCE' && (
                  <div className="grid grid-cols-3 gap-1">
                    {SOLO_SLTP_DISTANCES.map((dist) => {
                      const active = tpInput.trim() === String(dist);
                      return (
                        <button
                          key={dist}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleDistanceChip(setTpInput, tpInput, dist)}
                          style={{ touchAction: 'manipulation' }}
                          className={cn(
                            'font-num h-7 rounded border text-[11px] font-medium transition-colors',
                            active
                              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : 'border-border text-fg-muted hover:border-border-strong hover:text-fg',
                          )}
                        >
                          ${dist}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Distance computed levels hint */}
            {slTpMode === 'DISTANCE' && (evalResult.buyStopLoss || evalResult.buyTakeProfit) && (
              <div className="space-y-0.5 rounded-md bg-subtle px-2 py-1 font-num text-[10.5px] text-fg-muted">
                <p className="truncate">
                  <span className="font-semibold text-profit">BUY</span>{' '}
                  {evalResult.buyStopLoss ? `SL ${evalResult.buyStopLoss}` : 'SL —'} ·{' '}
                  {evalResult.buyTakeProfit ? `TP ${evalResult.buyTakeProfit}` : 'TP —'}
                </p>
                <p className="truncate">
                  <span className="font-semibold text-loss">SELL</span>{' '}
                  {evalResult.sellStopLoss ? `SL ${evalResult.sellStopLoss}` : 'SL —'} ·{' '}
                  {evalResult.sellTakeProfit ? `TP ${evalResult.sellTakeProfit}` : 'TP —'}
                </p>
              </div>
            )}

            {/* Price mode single-side notice */}
            {slTpMode === 'PRICE' &&
              (evalResult.previewSide === 'BUY' || evalResult.previewSide === 'SELL') && (
                <p className="text-[11px] text-fg-muted">
                  {vi
                    ? `Mức SL/TP hiện khớp chiều ${evalResult.previewSide} (chiều ngược tạm khoá).`
                    : `Levels match ${evalResult.previewSide} only (opposite side locked).`}
                </p>
              )}

            {/* Validation error copy */}
            {inlineErrorCopy && (
              <p role="alert" className="text-[11.5px] font-medium text-loss">
                {inlineErrorCopy}
              </p>
            )}
          </div>

          {/* 4. Realtime Est. Risk / Est. Reward / R:R */}
          {hasRiskPreview && (
            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-canvas/60 px-2.5 py-2 text-center">
              <div>
                <p className="text-[10.5px] text-fg-muted">{vi ? 'Rủi ro (SL)' : 'Est. Risk'}</p>
                <p className="font-num text-xs font-semibold text-loss">
                  {evalResult.estRiskUsd !== null
                    ? `-${formatCurrency(evalResult.estRiskUsd)}`
                    : '—'}
                </p>
              </div>
              <div className="border-x border-border px-1">
                <p className="text-[10.5px] text-fg-muted">{vi ? 'Mục tiêu (TP)' : 'Est. Reward'}</p>
                <p className="font-num text-xs font-semibold text-profit">
                  {evalResult.estRewardUsd !== null
                    ? `+${formatCurrency(evalResult.estRewardUsd)}`
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[10.5px] text-fg-muted">R:R</p>
                <p className="font-num text-xs font-semibold text-fg">
                  {evalResult.rrRatio !== null ? `1 : ${evalResult.rrRatio.toFixed(1)}` : '—'}
                </p>
              </div>
            </div>
          )}

          {/* 5. Prominent SELL / BUY Action Buttons with Flash Overlay & Keyboard Focus Refs */}
          <div ref={actionRowRef} className="grid grid-cols-2 gap-2.5 pt-0.5">
            <button
              ref={sellBtnRef}
              type="button"
              disabled={sellDisabled}
              onClick={() => void send('SELL')}
              style={{ touchAction: 'manipulation' }}
              className="relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 rounded-xl bg-rose-600 px-3 py-2 text-white shadow-sm transition-all duration-150 hover:bg-rose-500 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:opacity-40"
            >
              {flash && !sellDisabled && (
                <span
                  key={flash.seq}
                  aria-hidden="true"
                  className={cn('pointer-events-none absolute inset-0 rounded-xl', flashClass)}
                />
              )}
              <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-white/90">
                <span>SELL · Bid</span>
                <kbd className="hidden rounded bg-black/20 px-1 py-0.5 font-num text-[10px] leading-none lg:inline-flex">
                  S
                </kbd>
              </span>
              <span className="flex items-center gap-1.5 font-num text-base font-bold">
                {submittingSide === 'SELL' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  liveTick.bid.toFixed(2)
                )}
              </span>
            </button>

            <button
              ref={buyBtnRef}
              type="button"
              disabled={buyDisabled}
              onClick={() => void send('BUY')}
              style={{ touchAction: 'manipulation' }}
              className="relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 rounded-xl bg-emerald-600 px-3 py-2 text-white shadow-sm transition-all duration-150 hover:bg-emerald-500 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:opacity-40"
            >
              {flash && !buyDisabled && (
                <span
                  key={flash.seq}
                  aria-hidden="true"
                  className={cn('pointer-events-none absolute inset-0 rounded-xl', flashClass)}
                />
              )}
              <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-white/90">
                <span>BUY · Ask</span>
                <kbd className="hidden rounded bg-black/20 px-1 py-0.5 font-num text-[10px] leading-none lg:inline-flex">
                  B
                </kbd>
              </span>
              <span className="flex items-center gap-1.5 font-num text-base font-bold">
                {submittingSide === 'BUY' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  liveTick.ask.toFixed(2)
                )}
              </span>
            </button>
          </div>

          <p className="hidden text-center text-[11px] text-fg-faint lg:block">
            {vi
              ? 'Phím tắt: B chọn BUY · S chọn SELL · M tắt/bật âm thanh'
              : 'Shortcuts: B focus BUY · S focus SELL · M toggle sound'}
          </p>
        </CardContent>
      </Card>

      {/* Mobile Sticky 1-Thumb Quick-Trade Bar (< md only, aligns above AppShell's 54px mobile bottom nav) */}
      {!actionRowVisible && (
        <div
          data-testid="solo-mobile-quickbar"
          className="fixed inset-x-0 bottom-[calc(54px+env(safe-area-inset-bottom))] z-30 border-t border-border bg-surface/95 px-3 py-2 shadow-float backdrop-blur-md md:hidden"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="font-num rounded bg-hover px-1.5 py-0.5 font-semibold text-fg">
                {evalResult.lotsValid ? `${evalResult.normalizedLots} lot` : '—'}
              </span>
              {evalResult.insufficientMargin ? (
                <span className="truncate font-medium text-loss">
                  {vi ? 'Thiếu ký quỹ' : 'Low margin'}
                </span>
              ) : (
                slTpMode === 'DISTANCE' &&
                (slInput || tpInput) && (
                  <span className="font-num truncate text-fg-muted">
                    {slInput ? `SL $${slInput}` : ''}
                    {slInput && tpInput ? ' · ' : ''}
                    {tpInput ? `TP $${tpInput}` : ''}
                  </span>
                )
              )}
            </div>
            <span className={cn('font-num shrink-0 font-semibold', pnlColorClass(me.floatingPnl))}>
              {vi ? 'Thả nổi' : 'Float'} {formatCurrency(me.floatingPnl, 'USD', true)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={sellDisabled}
              onClick={() => void send('SELL')}
              style={{ touchAction: 'manipulation' }}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-rose-600 px-3 text-xs font-bold text-white transition-all active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40"
            >
              {submittingSide === 'SELL' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span className="sr-only">{vi ? 'Đang gửi lệnh SELL' : 'Submitting SELL'}</span>
                </>
              ) : (
                <>
                  <span>SELL</span>
                  <span className="font-num text-sm">{liveTick.bid.toFixed(2)}</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={buyDisabled}
              onClick={() => void send('BUY')}
              style={{ touchAction: 'manipulation' }}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white transition-all active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40"
            >
              {submittingSide === 'BUY' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span className="sr-only">{vi ? 'Đang gửi lệnh BUY' : 'Submitting BUY'}</span>
                </>
              ) : (
                <>
                  <span>BUY</span>
                  <span className="font-num text-sm">{liveTick.ask.toFixed(2)}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
