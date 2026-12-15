import Decimal from 'decimal.js';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { formatMoneyDecimal, normalizeDecimalString, parseSafeDecimal } from './capital.util';
import { TradeDirection, TradeDirectionEnum } from './enums';
import { DecimalStringSchema } from './webhook.schema';

export const DEFAULT_PAPER_FIXED_LOT = '0.01';
export const DEFAULT_PAPER_TIMEZONE = 'Asia/Ho_Chi_Minh';
const LOT_STEP = new Decimal('0.01');
const MIN_LOT = new Decimal('0.01');
const MAX_LOT = new Decimal('100');
const PARTIAL_RATIO_TOLERANCE = new Decimal('0.0001');

export type PaperCanonicalSymbol = 'XAUUSD' | 'BTCUSD' | 'ETHUSD' | 'EURUSD';
export type PaperSizingMode = 'RISK_PERCENT' | 'FIXED_LOT';

export const PaperSignalOutcomeEnum = z.enum(['TP', 'SL', 'BE', 'PARTIAL']);
export type PaperSignalOutcome = z.infer<typeof PaperSignalOutcomeEnum>;

interface SymbolSpec {
  contractSize: string;
  defaultSpreadPrice: string;
}

// shortcut: USD-quoted symbols only, add quote-to-USD conversion when bot supports JPY/cross pairs.
const USD_QUOTED_SPECS: Record<PaperCanonicalSymbol, SymbolSpec> = {
  XAUUSD: { contractSize: '100', defaultSpreadPrice: '0.25' },
  BTCUSD: { contractSize: '1', defaultSpreadPrice: '15' },
  ETHUSD: { contractSize: '1', defaultSpreadPrice: '1.5' },
  EURUSD: { contractSize: '100000', defaultSpreadPrice: '0.00012' },
};

const SYMBOL_ALIASES: Record<string, PaperCanonicalSymbol> = {
  XAU: 'XAUUSD',
  GOLD: 'XAUUSD',
  XAUUSD: 'XAUUSD',
  XAUUSDT: 'XAUUSD',
  PAXG: 'XAUUSD',
  PAXGUSDT: 'XAUUSD',
  BTC: 'BTCUSD',
  BTCUSD: 'BTCUSD',
  BTCUSDT: 'BTCUSD',
  ETH: 'ETHUSD',
  ETHUSD: 'ETHUSD',
  ETHUSDT: 'ETHUSD',
  EURUSD: 'EURUSD',
};

const BROKER_SUFFIX_REGEX =
  /^(XAUUSD|BTCUSD|ETHUSD|EURUSD)(?:[._-]?(?:M|C|R|PRO|RAW|STD|ECN|MICRO|CENT))$/;

export function normalizePaperSymbol(raw: string): PaperCanonicalSymbol {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s/]+/g, '');

  const direct = SYMBOL_ALIASES[cleaned];
  if (direct) return direct;

  const stripped = cleaned.replace(/-/g, '');
  const strippedAlias = SYMBOL_ALIASES[stripped];
  if (strippedAlias) return strippedAlias;

  const suffixMatch = BROKER_SUFFIX_REGEX.exec(cleaned);
  if (suffixMatch) {
    return suffixMatch[1] as PaperCanonicalSymbol;
  }

  throw new Error(
    `Unsupported paper symbol "${raw}". Supported USD-quoted symbols: XAUUSD, BTCUSD, ETHUSD, EURUSD`,
  );
}

const PositiveDecimalStringSchema = DecimalStringSchema.refine(
  (val) => new Decimal(val).gt(0),
  'Must be a positive decimal number',
);

const NullablePositiveDecimalStringSchema = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((val, ctx) => {
    if (val === null || val === undefined) return null;
    if (typeof val === 'string' && val.trim() === '') return null;
    const normalized = normalizeDecimalString(val);
    if (normalized === null || new Decimal(normalized).lte(0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Must be a positive decimal number or null',
      });
      return z.NEVER;
    }
    return normalized;
  });

export const PaperPartialCloseLegSchema = z.object({
  ratio: PositiveDecimalStringSchema.refine(
    (val) => new Decimal(val).lte(1),
    'Partial close ratio must be in (0, 1]',
  ),
  closePrice: PositiveDecimalStringSchema,
  label: z.string().trim().max(32).optional(),
});

export type PaperPartialCloseLeg = z.infer<typeof PaperPartialCloseLegSchema>;

export const PaperSignalClosedSchema = z
  .object({
    externalSignalId: z.string().trim().min(1).max(128),
    telegramMessageId: z
      .union([z.string(), z.number(), z.null(), z.undefined()])
      .transform((v) => {
        if (v === null || v === undefined) return null;
        const s = String(v).trim();
        return s.length > 0 ? s : null;
      })
      .optional(),
    symbol: z.string().trim().min(1).max(40),
    direction: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .pipe(TradeDirectionEnum),
    entry: PositiveDecimalStringSchema,
    sl: NullablePositiveDecimalStringSchema.optional(),
    tp: NullablePositiveDecimalStringSchema.optional(),
    closePrice: NullablePositiveDecimalStringSchema.optional(),
    outcome: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .pipe(PaperSignalOutcomeEnum),
    partialCloses: z.array(PaperPartialCloseLegSchema).optional(),
    openedAt: z.union([z.string().trim().min(1), z.number().finite()]),
    closedAt: z.union([z.string().trim().min(1), z.number().finite()]),
    timezone: z.string().trim().min(1).max(64).optional(),
    swap: DecimalStringSchema.optional().default('0'),
    meta: z
      .object({
        source: z.string().trim().max(32).optional(),
        tier: z.string().trim().max(64).optional(),
        timeframe: z.string().trim().max(16).optional(),
        note: z.string().trim().max(500).optional(),
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.outcome !== 'PARTIAL' && data.partialCloses !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['partialCloses'],
        message: 'partialCloses is only allowed when outcome is PARTIAL',
      });
      return;
    }

    if (data.outcome === 'PARTIAL') {
      if (!data.partialCloses || data.partialCloses.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['partialCloses'],
          message: 'partialCloses is required and must be non-empty when outcome is PARTIAL',
        });
        return;
      }

      const ratioSum = data.partialCloses.reduce(
        (acc, leg) => acc.plus(new Decimal(leg.ratio)),
        new Decimal(0),
      );
      if (ratioSum.minus(1).abs().gt(PARTIAL_RATIO_TOLERANCE)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['partialCloses'],
          message: `partialCloses ratios must sum to 1 (received ${ratioSum.toFixed()})`,
        });
      }
    }
  });

export type PaperSignalClosedPayload = z.infer<typeof PaperSignalClosedSchema>;

export interface PaperTradeConfig {
  sizingMode: PaperSizingMode;
  initialCapital: Decimal.Value;
  riskPercent: Decimal.Value;
  fixedLot?: Decimal.Value;
  xauSpreadPrice?: Decimal.Value;
  commissionPerLot?: Decimal.Value;
  displayTimezone?: string;
}

export interface NormalizedPaperTimestamp {
  utcDate: Date;
  isoUtc7: string;
  dateUtc7: string;
}

export interface ComputedPaperTrade {
  externalId: string;
  symbol: PaperCanonicalSymbol;
  direction: TradeDirection;
  volume: string;
  openTimeUtc: Date;
  closeTimeUtc: Date;
  openTimeUtc7: string;
  closeTimeUtc7: string;
  tradingDateUtc7: string;
  holdingSeconds: number;
  openPrice: string;
  closePrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
  initialStopLoss: string | null;
  initialRiskAmount: string | null;
  rMultiple: string | null;
  grossPnl: string;
  commission: string;
  swap: string;
  netPnl: string;
  spreadCost: string;
  warnings: string[];
  note: string;
}

const FALLBACK_TIME_FORMATS = [
  'yyyy-MM-dd HH:mm:ss',
  'yyyy-MM-dd HH:mm:ss.SSS',
  'yyyy.MM.dd HH:mm:ss',
  'yyyy.MM.dd HH:mm',
];

export function normalizePaperTimestamp(
  input: string | number,
  inputTimezone = DEFAULT_PAPER_TIMEZONE,
  displayTimezone = DEFAULT_PAPER_TIMEZONE,
): NormalizedPaperTimestamp {
  let dt: DateTime;

  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) {
      throw new Error(`Invalid timestamp: ${input}`);
    }
    // Accept both 10-digit Unix seconds (e.g. Telegram message.date) and 13-digit ms.
    dt =
      Math.abs(input) < 1e11
        ? DateTime.fromSeconds(input, { zone: 'utc' })
        : DateTime.fromMillis(input, { zone: 'utc' });
    if (!dt.isValid || dt.year < 2000) {
      throw new Error(`Invalid timestamp: ${input}`);
    }
  } else {
    const trimmed = String(input ?? '').trim();
    if (!trimmed) {
      throw new Error('Timestamp cannot be empty');
    }
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
      dt = DateTime.fromISO(trimmed, { setZone: true });
    } else {
      dt = DateTime.fromISO(trimmed, { zone: inputTimezone });
      if (!dt.isValid) {
        for (const fmt of FALLBACK_TIME_FORMATS) {
          const candidate = DateTime.fromFormat(trimmed, fmt, { zone: inputTimezone });
          if (candidate.isValid) {
            dt = candidate;
            break;
          }
        }
      }
    }
  }

  if (!dt.isValid) {
    throw new Error(`Invalid timestamp "${input}"`);
  }

  const utcDt = dt.toUTC();
  const displayDt = utcDt.setZone(displayTimezone);
  if (!displayDt.isValid) {
    throw new Error(`Invalid displayTimezone "${displayTimezone}"`);
  }

  return {
    utcDate: utcDt.toJSDate(),
    isoUtc7: displayDt.toISO() ?? utcDt.toISO()!,
    dateUtc7: displayDt.toFormat('yyyy-MM-dd'),
  };
}

function formatPriceTrimmed(value: Decimal): string {
  return value.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed();
}

function formatMoneyZeroSafe(value: Decimal): string {
  const rounded = value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return formatMoneyDecimal(rounded.isZero() ? new Decimal(0) : rounded);
}

function quantizeLot(rawLot: Decimal): { lot: Decimal; clamped?: 'MIN' | 'MAX' } {
  const floored = rawLot.div(LOT_STEP).floor().mul(LOT_STEP);
  if (floored.lt(MIN_LOT)) {
    return { lot: MIN_LOT, clamped: 'MIN' };
  }
  if (floored.gt(MAX_LOT)) {
    return { lot: MAX_LOT, clamped: 'MAX' };
  }
  return { lot: floored };
}

function resolveExitLegs(
  payload: PaperSignalClosedPayload,
): Array<{ ratio: Decimal; closePrice: Decimal; label?: string }> {
  if (payload.outcome === 'PARTIAL') {
    if (!payload.partialCloses || payload.partialCloses.length === 0) {
      throw new Error('partialCloses is required when outcome is PARTIAL');
    }
    const legs = payload.partialCloses.map((leg) => ({
      ratio: new Decimal(leg.ratio),
      closePrice: new Decimal(leg.closePrice),
      label: leg.label,
    }));
    const ratioSum = legs.reduce((acc, l) => acc.plus(l.ratio), new Decimal(0));
    if (ratioSum.minus(1).abs().gt(PARTIAL_RATIO_TOLERANCE)) {
      throw new Error(`partialCloses ratios must sum to 1 (received ${ratioSum.toFixed()})`);
    }
    return legs;
  }

  if (payload.partialCloses !== undefined) {
    throw new Error('partialCloses is only allowed when outcome is PARTIAL');
  }

  let exitPriceStr: string | null = null;
  if (payload.outcome === 'TP') {
    exitPriceStr = payload.closePrice ?? payload.tp ?? null;
  } else if (payload.outcome === 'SL') {
    exitPriceStr = payload.closePrice ?? payload.sl ?? null;
  } else {
    exitPriceStr = payload.closePrice ?? payload.entry;
  }

  if (!exitPriceStr) {
    throw new Error(`Missing closePrice for outcome ${payload.outcome}`);
  }

  return [{ ratio: new Decimal(1), closePrice: new Decimal(exitPriceStr) }];
}

export function calculatePaperTrade(
  payload: PaperSignalClosedPayload,
  config: PaperTradeConfig,
): ComputedPaperTrade {
  const symbol = normalizePaperSymbol(payload.symbol);
  const spec = USD_QUOTED_SPECS[symbol];
  const contractSize = new Decimal(spec.contractSize);
  const displayTz = config.displayTimezone || DEFAULT_PAPER_TIMEZONE;
  const inputTz = payload.timezone || displayTz;

  const openTs = normalizePaperTimestamp(payload.openedAt, inputTz, displayTz);
  const closeTs = normalizePaperTimestamp(payload.closedAt, inputTz, displayTz);
  if (closeTs.utcDate.getTime() < openTs.utcDate.getTime()) {
    throw new Error('closedAt must be greater than or equal to openedAt');
  }

  const holdingSeconds = Math.floor((closeTs.utcDate.getTime() - openTs.utcDate.getTime()) / 1000);
  const entry = new Decimal(payload.entry);
  const rawSl = payload.sl ? new Decimal(payload.sl) : null;
  const rawTp = payload.tp ? new Decimal(payload.tp) : null;
  const legs = resolveExitLegs(payload);
  const warnings: string[] = [];

  let effectiveSl: Decimal | null = null;
  if (rawSl !== null) {
    const validSide = payload.direction === 'BUY' ? rawSl.lt(entry) : rawSl.gt(entry);
    if (validSide) {
      effectiveSl = rawSl;
    } else {
      warnings.push('INVALID_SL_SIDE_IGNORED');
    }
  }

  const configuredFixedLot =
    parseSafeDecimal(config.fixedLot ?? DEFAULT_PAPER_FIXED_LOT) ??
    new Decimal(DEFAULT_PAPER_FIXED_LOT);
  const safeFixedLot = quantizeLot(configuredFixedLot).lot;

  const initialCapital = parseSafeDecimal(config.initialCapital) ?? new Decimal(0);
  const riskPercent = parseSafeDecimal(config.riskPercent) ?? new Decimal(0);
  const slDist = effectiveSl ? entry.minus(effectiveSl).abs() : null;
  const riskPerLot = slDist ? slDist.mul(contractSize) : null;

  let volume: Decimal;
  if (config.sizingMode === 'FIXED_LOT') {
    volume = safeFixedLot;
  } else if (riskPerLot && riskPerLot.gt(0) && initialCapital.gt(0) && riskPercent.gt(0)) {
    const targetRiskUsd = initialCapital.mul(riskPercent).div(100);
    const quantized = quantizeLot(targetRiskUsd.div(riskPerLot));
    volume = quantized.lot;
    if (quantized.clamped === 'MIN') warnings.push('LOT_CLAMPED_TO_MIN');
    if (quantized.clamped === 'MAX') warnings.push('LOT_CLAMPED_TO_MAX');
  } else {
    volume = safeFixedLot;
    warnings.push('MISSING_SL_FALLBACK_TO_FIXED_LOT');
  }

  const dirSign = payload.direction === 'BUY' ? new Decimal(1) : new Decimal(-1);
  let rawGrossPnl = new Decimal(0);
  let weightedCloseSum = new Decimal(0);
  let ratioTotal = new Decimal(0);

  for (const leg of legs) {
    const legVolume = volume.mul(leg.ratio);
    const priceDiff = leg.closePrice.minus(entry).mul(dirSign);
    rawGrossPnl = rawGrossPnl.plus(priceDiff.mul(contractSize).mul(legVolume));
    weightedCloseSum = weightedCloseSum.plus(leg.closePrice.mul(leg.ratio));
    ratioTotal = ratioTotal.plus(leg.ratio);
  }

  const weightedClosePrice = weightedCloseSum.div(ratioTotal);
  const parsedXauSpread =
    symbol === 'XAUUSD' && config.xauSpreadPrice !== undefined
      ? parseSafeDecimal(config.xauSpreadPrice)
      : null;
  const effectiveSpread = parsedXauSpread ?? new Decimal(spec.defaultSpreadPrice);
  const spreadPrice = effectiveSpread.gt(0) ? effectiveSpread : new Decimal(0);
  const spreadCost = spreadPrice.mul(contractSize).mul(volume);

  const parsedCommission =
    config.commissionPerLot !== undefined ? parseSafeDecimal(config.commissionPerLot) : null;
  const effectiveCommission = parsedCommission ?? new Decimal('7');
  const commissionPerLot = effectiveCommission.gt(0) ? effectiveCommission : new Decimal(0);

  const grossPnl = rawGrossPnl.minus(spreadCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const commissionAbs = commissionPerLot.mul(volume).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const commission = commissionAbs.isZero() ? new Decimal(0) : commissionAbs.neg();
  const swap = (parseSafeDecimal(payload.swap) ?? new Decimal(0)).toDecimalPlaces(
    2,
    Decimal.ROUND_HALF_UP,
  );
  const netPnl = grossPnl.plus(commission).plus(swap).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  let initialRiskAmount: Decimal | null = null;
  let rMultiple: Decimal | null = null;
  if (effectiveSl && slDist && slDist.gt(0)) {
    // Derive risk from post-rounding/post-clamping volume so R-Multiple reflects actual position risk.
    initialRiskAmount = volume.mul(slDist).mul(contractSize).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (initialRiskAmount.gt(0)) {
      const rawR = netPnl.div(initialRiskAmount).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
      rMultiple = rawR.isZero() ? new Decimal(0) : rawR;
    }
  }

  const headerParts = [
    payload.meta?.source,
    payload.meta?.tier,
    payload.meta?.timeframe,
  ].filter(Boolean);
  const tagPrefix = headerParts.length > 0 ? `[Bot ${headerParts.join(' | ')}]` : '[Bot Paper]';
  const legsSummary =
    payload.outcome === 'PARTIAL'
      ? ` (${legs
          .map(
            (l) =>
              `${l.ratio.mul(100).toDecimalPlaces(0).toFixed()}%${l.label ? ` ${l.label}` : ''} @ ${formatPriceTrimmed(l.closePrice)}`,
          )
          .join(', ')})`
      : '';
  const tgPart = payload.telegramMessageId ? ` | TG #${payload.telegramMessageId}` : '';
  const extraNote = payload.meta?.note ? ` | ${payload.meta.note}` : '';
  const note = `${tagPrefix} Outcome: ${payload.outcome}${legsSummary} | Spread: $${formatMoneyZeroSafe(spreadCost)}${tgPart}${extraNote}`;

  return {
    externalId: payload.externalSignalId,
    symbol,
    direction: payload.direction,
    volume: volume.toFixed(2),
    openTimeUtc: openTs.utcDate,
    closeTimeUtc: closeTs.utcDate,
    openTimeUtc7: openTs.isoUtc7,
    closeTimeUtc7: closeTs.isoUtc7,
    tradingDateUtc7: closeTs.dateUtc7,
    holdingSeconds,
    openPrice: formatPriceTrimmed(entry),
    closePrice: formatPriceTrimmed(weightedClosePrice),
    stopLoss: effectiveSl ? formatPriceTrimmed(effectiveSl) : null,
    takeProfit: rawTp ? formatPriceTrimmed(rawTp) : null,
    initialStopLoss: effectiveSl ? formatPriceTrimmed(effectiveSl) : null,
    initialRiskAmount: initialRiskAmount ? formatMoneyZeroSafe(initialRiskAmount) : null,
    rMultiple: rMultiple ? rMultiple.toFixed(4) : null,
    grossPnl: formatMoneyZeroSafe(grossPnl),
    commission: formatMoneyZeroSafe(commission),
    swap: formatMoneyZeroSafe(swap),
    netPnl: formatMoneyZeroSafe(netPnl),
    spreadCost: formatMoneyZeroSafe(spreadCost),
    warnings,
    note,
  };
}
