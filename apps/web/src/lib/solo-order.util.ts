export const SOLO_LOT_PRESETS = ['0.01', '0.05', '0.10', '0.50', '1.00'] as const;
export const SOLO_SLTP_DISTANCES = [3, 5, 10] as const;

export const SOLO_CONTRACT_OZ = 100;
export const SOLO_LEVERAGE = 100;
export const SOLO_MIN_LOTS = 0.01;
export const SOLO_MAX_LOTS = 100;

export type SlTpMode = 'DISTANCE' | 'PRICE';

export type SoloOrderErrorCode =
  | 'INVALID_LOTS'
  | 'INSUFFICIENT_MARGIN'
  | 'INVALID_SL_DISTANCE'
  | 'INVALID_TP_DISTANCE'
  | 'INVALID_SL_PRICE'
  | 'INVALID_TP_PRICE'
  | 'PRICE_CONFLICT';

export interface SoloOrderEvalInput {
  lotsInput: string;
  slInput: string;
  tpInput: string;
  mode: SlTpMode;
  price: number;
  freeMargin: number;
}

export interface SoloOrderPayload {
  side: 'BUY' | 'SELL';
  lots: string;
  stopLoss?: string;
  takeProfit?: string;
}

export interface SoloOrderEvalResult {
  lotsValid: boolean;
  lots: number;
  normalizedLots: string;
  requiredMargin: number;
  freeMargin: number;
  marginUsagePct: number;
  insufficientMargin: boolean;
  marginShortfall: number;
  slInvalid: boolean;
  tpInvalid: boolean;
  buyStopLoss: string | null;
  buyTakeProfit: string | null;
  sellStopLoss: string | null;
  sellTakeProfit: string | null;
  canBuy: boolean;
  canSell: boolean;
  buyDisabledReason: SoloOrderErrorCode | null;
  sellDisabledReason: SoloOrderErrorCode | null;
  slTpError: SoloOrderErrorCode | null;
  formError: SoloOrderErrorCode | null;
  previewSide: 'BOTH' | 'BUY' | 'SELL' | null;
  estRiskUsd: number | null;
  estRewardUsd: number | null;
  rrRatio: number | null;
  buyPayload: SoloOrderPayload | null;
  sellPayload: SoloOrderPayload | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const THOUSANDS_RE = /^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/;

function parseNumericInput(raw: string): { present: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { present: false, value: null };
  // Giữ đúng số lớn có dấu phẩy hàng nghìn (VD: "3,050" / "3,050.25"), đồng thời hỗ trợ dấu phẩy thập phân (VD: "0,10")
  const normalized = THOUSANDS_RE.test(trimmed)
    ? trimmed.replace(/,/g, '')
    : trimmed.includes(',') && !trimmed.includes('.') && (trimmed.match(/,/g)?.length ?? 0) === 1
      ? trimmed.replace(',', '.')
      : trimmed;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return { present: true, value: null };
  return { present: true, value: n };
}

/** Bước tăng/giảm lot theo đơn vị cent (0.01), clamp chặt trong [0.01, 100.00] để tránh lệch float. */
export function stepSoloLots(current: string, delta: number): string {
  const parsed = parseNumericInput(current);
  const base =
    parsed.value !== null && parsed.value >= SOLO_MIN_LOTS ? parsed.value : SOLO_MIN_LOTS;
  const nextCents = Math.round(base * 100) + Math.round(delta * 100);
  const clampedCents = Math.min(Math.max(nextCents, 1), SOLO_MAX_LOTS * 100);
  return (clampedCents / 100).toFixed(2);
}

/**
 * Đánh giá toàn bộ form đặt lệnh Solo XAU/USD theo giá tick realtime.
 * Khớp công thức backend `gold.ts` và validation `solo.service.ts` sau khi làm tròn 2 chữ số.
 */
export function evaluateSoloOrder(input: SoloOrderEvalInput): SoloOrderEvalResult {
  const { lotsInput, slInput, tpInput, mode, price: rawPrice, freeMargin } = input;
  const price = Number.isFinite(rawPrice) ? round2(rawPrice) : 0;
  const validPrice = price > 0;

  const lotsParsed = parseNumericInput(lotsInput);
  const rawLots = lotsParsed.value ?? 0;
  const lotsValid =
    lotsParsed.present &&
    lotsParsed.value !== null &&
    rawLots >= SOLO_MIN_LOTS &&
    rawLots <= SOLO_MAX_LOTS;
  // Dùng đúng số lot đã làm tròn 2 chữ số (khớp payload gửi server) cho mọi phép tính Margin & Risk/Reward
  const effectiveLots = lotsValid ? round2(rawLots) : 0;
  const normalizedLots = lotsValid ? effectiveLots.toFixed(2) : '';

  const requiredMargin =
    lotsValid && validPrice
      ? round2((effectiveLots * price * SOLO_CONTRACT_OZ) / SOLO_LEVERAGE)
      : 0;
  const safeFreeMargin = Number.isFinite(freeMargin) ? freeMargin : 0;
  const insufficientMargin = lotsValid && validPrice && requiredMargin > safeFreeMargin;
  const marginShortfall = insufficientMargin
    ? round2(Math.max(0, requiredMargin - Math.max(0, safeFreeMargin)))
    : 0;
  const marginUsagePct =
    safeFreeMargin > 0
      ? Math.min(100, round2((requiredMargin / safeFreeMargin) * 100))
      : requiredMargin > 0
        ? 100
        : 0;

  const slParsed = parseNumericInput(slInput);
  const tpParsed = parseNumericInput(tpInput);

  let slInvalid = false;
  let tpInvalid = false;
  let buyStopLoss: string | null = null;
  let buyTakeProfit: string | null = null;
  let sellStopLoss: string | null = null;
  let sellTakeProfit: string | null = null;

  let buyLevelsValid = true;
  let sellLevelsValid = true;
  let buyLevelErr: SoloOrderErrorCode | null = null;
  let sellLevelErr: SoloOrderErrorCode | null = null;
  let slTpError: SoloOrderErrorCode | null = null;

  let previewSide: 'BOTH' | 'BUY' | 'SELL' | null = null;
  let estRiskUsd: number | null = null;
  let estRewardUsd: number | null = null;
  let rrRatio: number | null = null;

  if (mode === 'DISTANCE') {
    const slDistRaw = slParsed.present && slParsed.value !== null ? round2(slParsed.value) : null;
    const tpDistRaw = tpParsed.present && tpParsed.value !== null ? round2(tpParsed.value) : null;

    slInvalid =
      slParsed.present &&
      (slDistRaw === null || slDistRaw < 0.01 || (validPrice && round2(price - slDistRaw) <= 0));
    tpInvalid =
      tpParsed.present &&
      (tpDistRaw === null || tpDistRaw < 0.01 || (validPrice && round2(price - tpDistRaw) <= 0));

    if (slInvalid) {
      buyLevelsValid = false;
      sellLevelsValid = false;
      buyLevelErr = 'INVALID_SL_DISTANCE';
      sellLevelErr = 'INVALID_SL_DISTANCE';
      slTpError = 'INVALID_SL_DISTANCE';
    }
    if (tpInvalid) {
      buyLevelsValid = false;
      sellLevelsValid = false;
      buyLevelErr ??= 'INVALID_TP_DISTANCE';
      sellLevelErr ??= 'INVALID_TP_DISTANCE';
      slTpError ??= 'INVALID_TP_DISTANCE';
    }

    if (!slInvalid && !tpInvalid && validPrice) {
      const slDist = slParsed.present ? slDistRaw : null;
      const tpDist = tpParsed.present ? tpDistRaw : null;

      if (slDist !== null) {
        const bSl = round2(price - slDist);
        const sSl = round2(price + slDist);
        if (bSl < price && sSl > price && bSl > 0) {
          buyStopLoss = bSl.toFixed(2);
          sellStopLoss = sSl.toFixed(2);
        } else {
          slInvalid = true;
          buyLevelsValid = false;
          sellLevelsValid = false;
          buyLevelErr = 'INVALID_SL_DISTANCE';
          sellLevelErr = 'INVALID_SL_DISTANCE';
          slTpError ??= 'INVALID_SL_DISTANCE';
        }
      }

      if (tpDist !== null) {
        const bTp = round2(price + tpDist);
        const sTp = round2(price - tpDist);
        if (bTp > price && sTp < price && sTp > 0) {
          buyTakeProfit = bTp.toFixed(2);
          sellTakeProfit = sTp.toFixed(2);
        } else {
          tpInvalid = true;
          buyLevelsValid = false;
          sellLevelsValid = false;
          buyLevelErr ??= 'INVALID_TP_DISTANCE';
          sellLevelErr ??= 'INVALID_TP_DISTANCE';
          slTpError ??= 'INVALID_TP_DISTANCE';
        }
      }

      if (buyLevelsValid && sellLevelsValid && (slDist !== null || tpDist !== null)) {
        previewSide = 'BOTH';
        if (lotsValid) {
          if (slDist !== null) estRiskUsd = round2(slDist * effectiveLots * SOLO_CONTRACT_OZ);
          if (tpDist !== null) estRewardUsd = round2(tpDist * effectiveLots * SOLO_CONTRACT_OZ);
        }
        if (slDist !== null && tpDist !== null && slDist > 0) {
          rrRatio = round2(tpDist / slDist);
        }
      }
    }
  } else {
    // PRICE mode: làm tròn 2 chữ số trước khi so sánh với price để khớp tuyệt đối payload gửi lên solo.service.ts
    const slVal = slParsed.present && slParsed.value !== null ? round2(slParsed.value) : null;
    const tpVal = tpParsed.present && tpParsed.value !== null ? round2(tpParsed.value) : null;

    slInvalid = slParsed.present && (slVal === null || slVal <= 0);
    tpInvalid = tpParsed.present && (tpVal === null || tpVal <= 0);

    if (slInvalid) {
      buyLevelsValid = false;
      sellLevelsValid = false;
      buyLevelErr = 'INVALID_SL_PRICE';
      sellLevelErr = 'INVALID_SL_PRICE';
      slTpError = 'INVALID_SL_PRICE';
    }
    if (tpInvalid) {
      buyLevelsValid = false;
      sellLevelsValid = false;
      buyLevelErr ??= 'INVALID_TP_PRICE';
      sellLevelErr ??= 'INVALID_TP_PRICE';
      slTpError ??= 'INVALID_TP_PRICE';
    }

    if (!slInvalid && !tpInvalid && validPrice) {
      const buySlOk = slVal === null || slVal < price;
      const buyTpOk = tpVal === null || tpVal > price;
      const sellSlOk = slVal === null || slVal > price;
      const sellTpOk = tpVal === null || tpVal < price;

      buyLevelsValid = buySlOk && buyTpOk;
      sellLevelsValid = sellSlOk && sellTpOk;

      if (!buySlOk) buyLevelErr = 'INVALID_SL_PRICE';
      else if (!buyTpOk) buyLevelErr = 'INVALID_TP_PRICE';

      if (!sellSlOk) sellLevelErr = 'INVALID_SL_PRICE';
      else if (!sellTpOk) sellLevelErr = 'INVALID_TP_PRICE';

      if (buyLevelsValid) {
        buyStopLoss = slVal !== null ? slVal.toFixed(2) : null;
        buyTakeProfit = tpVal !== null ? tpVal.toFixed(2) : null;
      }
      if (sellLevelsValid) {
        sellStopLoss = slVal !== null ? slVal.toFixed(2) : null;
        sellTakeProfit = tpVal !== null ? tpVal.toFixed(2) : null;
      }

      if (slVal !== null || tpVal !== null) {
        if (buyLevelsValid && !sellLevelsValid) {
          previewSide = 'BUY';
        } else if (sellLevelsValid && !buyLevelsValid) {
          previewSide = 'SELL';
        } else if (!buyLevelsValid && !sellLevelsValid) {
          slInvalid = slVal !== null;
          tpInvalid = tpVal !== null;
          slTpError = 'PRICE_CONFLICT';
        }

        if (previewSide === 'BUY' || previewSide === 'SELL') {
          const riskDist = slVal !== null ? round2(Math.abs(price - slVal)) : null;
          const rewardDist = tpVal !== null ? round2(Math.abs(tpVal - price)) : null;
          if (lotsValid) {
            if (riskDist !== null) estRiskUsd = round2(riskDist * effectiveLots * SOLO_CONTRACT_OZ);
            if (rewardDist !== null) estRewardUsd = round2(rewardDist * effectiveLots * SOLO_CONTRACT_OZ);
          }
          if (riskDist !== null && rewardDist !== null && riskDist > 0) {
            rrRatio = round2(rewardDist / riskDist);
          }
        }
      }
    }
  }

  const baseError: SoloOrderErrorCode | null = !lotsValid
    ? 'INVALID_LOTS'
    : insufficientMargin
      ? 'INSUFFICIENT_MARGIN'
      : null;

  const formError: SoloOrderErrorCode | null = !lotsValid
    ? 'INVALID_LOTS'
    : slTpError ?? (insufficientMargin ? 'INSUFFICIENT_MARGIN' : null);

  const canBuy = validPrice && baseError === null && buyLevelsValid;
  const canSell = validPrice && baseError === null && sellLevelsValid;

  const buyDisabledReason = baseError ?? buyLevelErr;
  const sellDisabledReason = baseError ?? sellLevelErr;

  const buyPayload: SoloOrderPayload | null = canBuy
    ? {
        side: 'BUY',
        lots: normalizedLots,
        ...(buyStopLoss ? { stopLoss: buyStopLoss } : {}),
        ...(buyTakeProfit ? { takeProfit: buyTakeProfit } : {}),
      }
    : null;

  const sellPayload: SoloOrderPayload | null = canSell
    ? {
        side: 'SELL',
        lots: normalizedLots,
        ...(sellStopLoss ? { stopLoss: sellStopLoss } : {}),
        ...(sellTakeProfit ? { takeProfit: sellTakeProfit } : {}),
      }
    : null;

  return {
    lotsValid,
    lots: effectiveLots,
    normalizedLots,
    requiredMargin,
    freeMargin: safeFreeMargin,
    marginUsagePct,
    insufficientMargin,
    marginShortfall,
    slInvalid,
    tpInvalid,
    buyStopLoss,
    buyTakeProfit,
    sellStopLoss,
    sellTakeProfit,
    canBuy,
    canSell,
    buyDisabledReason,
    sellDisabledReason,
    slTpError,
    formError,
    previewSide,
    estRiskUsd,
    estRewardUsd,
    rrRatio,
    buyPayload,
    sellPayload,
  };
}
