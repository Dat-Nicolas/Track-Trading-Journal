import Decimal from 'decimal.js';
import {
  calculatePaperTrade,
  DEFAULT_PAPER_FIXED_LOT,
  normalizePaperSymbol,
  normalizePaperTimestamp,
  PaperSignalClosedSchema,
  PaperTradeConfig,
  reconcileAccountCapital,
} from '@trackdailytrade/shared';

describe('Paper Trade pure domain utilities (@trackdailytrade/shared)', () => {
  const baseConfig: PaperTradeConfig = {
    sizingMode: 'RISK_PERCENT',
    initialCapital: '10000.00',
    riskPercent: '1',
    fixedLot: DEFAULT_PAPER_FIXED_LOT,
    xauSpreadPrice: '0.25',
    commissionPerLot: '7',
    displayTimezone: 'Asia/Ho_Chi_Minh',
  };

  describe('normalizePaperSymbol', () => {
    it('normalizes USD-quoted aliases and broker suffixes to canonical symbols', () => {
      expect(normalizePaperSymbol('XAUUSD')).toBe('XAUUSD');
      expect(normalizePaperSymbol('XAUUSDm')).toBe('XAUUSD');
      expect(normalizePaperSymbol('XAU/USD')).toBe('XAUUSD');
      expect(normalizePaperSymbol('GOLD')).toBe('XAUUSD');
      expect(normalizePaperSymbol('xau')).toBe('XAUUSD');
      expect(normalizePaperSymbol('XAUUSD.c')).toBe('XAUUSD');
      expect(normalizePaperSymbol('XAUUSD_PRO')).toBe('XAUUSD');
      expect(normalizePaperSymbol('BTCUSDT')).toBe('BTCUSD');
      expect(normalizePaperSymbol('ETH/USD')).toBe('ETHUSD');
      expect(normalizePaperSymbol('EURUSDm')).toBe('EURUSD');
    });

    it('rejects unsupported non-USD-quoted and non-trade symbols', () => {
      expect(() => normalizePaperSymbol('USDJPY')).toThrow(/Unsupported paper symbol/i);
      expect(() => normalizePaperSymbol('BALANCE')).toThrow(/Unsupported paper symbol/i);
      expect(() => normalizePaperSymbol('   ')).toThrow(/Unsupported paper symbol/i);
    });
  });

  describe('PaperSignalClosedSchema contract rules', () => {
    const validBase = {
      externalSignalId: 'BB:1001',
      symbol: 'XAUUSDm',
      direction: 'buy',
      entry: 2650,
      sl: 2640,
      tp: 2670,
      closePrice: 2670,
      outcome: 'TP',
      openedAt: '2026-05-04T16:45:00.000Z',
      closedAt: '2026-05-04T17:15:00.000Z',
    };

    it('rejects partialCloses when outcome is not PARTIAL', () => {
      for (const outcome of ['TP', 'SL', 'BE'] as const) {
        const parsed = PaperSignalClosedSchema.safeParse({
          ...validBase,
          outcome,
          partialCloses: [
            { ratio: 0.5, closePrice: 2660 },
            { ratio: 0.5, closePrice: 2670 },
          ],
        });
        expect(parsed.success).toBe(false);
      }
    });

    it('requires partialCloses with ratios summing to 1 when outcome is PARTIAL', () => {
      const missingLegs = PaperSignalClosedSchema.safeParse({
        ...validBase,
        outcome: 'PARTIAL',
      });
      expect(missingLegs.success).toBe(false);

      const badRatioSum = PaperSignalClosedSchema.safeParse({
        ...validBase,
        outcome: 'PARTIAL',
        partialCloses: [
          { ratio: 0.5, closePrice: 2660 },
          { ratio: 0.3, closePrice: 2670 },
        ],
      });
      expect(badRatioSum.success).toBe(false);
    });

    it('rejects invalid directions other than BUY/SELL', () => {
      const parsed = PaperSignalClosedSchema.safeParse({
        ...validBase,
        direction: 'LONG',
      });
      expect(parsed.success).toBe(false);
    });
  });

  describe('calculatePaperTrade core PnL, sizing, spread, commission, and R-Multiple', () => {
    it('computes Win TP with RISK_PERCENT 1% and deducts simulated spread + commission', () => {
      const payload = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:101',
        symbol: 'XAUUSDm',
        direction: 'BUY',
        entry: 2650,
        sl: 2640,
        tp: 2670,
        closePrice: 2670,
        outcome: 'TP',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T11:30:00.000Z',
      });

      const res = calculatePaperTrade(payload, baseConfig);

      expect(res.symbol).toBe('XAUUSD');
      expect(res.direction).toBe('BUY');
      expect(res.volume).toBe('0.10');
      expect(res.initialRiskAmount).toBe('100.00');
      expect(res.spreadCost).toBe('2.50');
      expect(res.grossPnl).toBe('197.50');
      expect(res.commission).toBe('-0.70');
      expect(res.swap).toBe('0.00');
      expect(res.netPnl).toBe('196.80');
      expect(res.rMultiple).toBe('1.9680');
      expect(res.holdingSeconds).toBe(5400);
      expect(res.warnings).toEqual([]);
    });

    it('computes Loss SL accurately for SELL direction with spread + commission', () => {
      const payload = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:102',
        symbol: 'GOLD',
        direction: 'SELL',
        entry: 2650,
        sl: 2660,
        tp: 2630,
        closePrice: 2660,
        outcome: 'SL',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T10:20:00.000Z',
      });

      const res = calculatePaperTrade(payload, baseConfig);

      expect(res.symbol).toBe('XAUUSD');
      expect(res.volume).toBe('0.10');
      expect(res.initialRiskAmount).toBe('100.00');
      expect(res.grossPnl).toBe('-102.50');
      expect(res.commission).toBe('-0.70');
      expect(res.netPnl).toBe('-103.20');
      expect(res.rMultiple).toBe('-1.0320');
    });

    it('rounds RISK_PERCENT volume down to 0.01 step and derives initialRiskAmount & rMultiple from rounded volume on odd SL distance', () => {
      // Target risk = $100, slDist = 7 -> riskPerLot = $700 -> rawLot = 0.142857 -> rounded volume = 0.14
      // Actual initialRiskAmount = 0.14 * 7 * 100 = $98.00 (NOT $100.00!)
      const payload = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:103',
        symbol: 'XAUUSD',
        direction: 'BUY',
        entry: 2650,
        sl: 2643,
        tp: 2664,
        closePrice: 2664,
        outcome: 'TP',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T10:45:00.000Z',
      });

      const res = calculatePaperTrade(payload, baseConfig);

      expect(res.volume).toBe('0.14');
      expect(res.initialRiskAmount).toBe('98.00');
      // rawGross = 14 * 100 * 0.14 = 196.00; spread = 0.25 * 100 * 0.14 = 3.50 -> gross = 192.50
      // commission = -7 * 0.14 = -0.98 -> netPnl = 191.52 -> R = 191.52 / 98.00 = 1.9543
      expect(res.grossPnl).toBe('192.50');
      expect(res.commission).toBe('-0.98');
      expect(res.netPnl).toBe('191.52');
      expect(res.rMultiple).toBe('1.9543');
    });

    it('clamps volume to minimum 0.01 lot when SL is very wide and recalculates initialRiskAmount from clamped 0.01 lot', () => {
      // Target risk = $100, slDist = 150 -> riskPerLot = $15,000 -> rawLot = 0.00666 -> clamped to 0.01
      // Actual initialRiskAmount = 0.01 * 150 * 100 = $150.00
      const payload = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:104',
        symbol: 'XAUUSD',
        direction: 'BUY',
        entry: 2650,
        sl: 2500,
        closePrice: 2500,
        outcome: 'SL',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T12:00:00.000Z',
      });

      const res = calculatePaperTrade(payload, baseConfig);

      expect(res.volume).toBe('0.01');
      expect(res.initialRiskAmount).toBe('150.00');
      expect(res.grossPnl).toBe('-150.25');
      expect(res.commission).toBe('-0.07');
      expect(res.netPnl).toBe('-150.32');
      expect(res.rMultiple).toBe('-1.0021');
      expect(res.warnings).toContain('LOT_CLAMPED_TO_MIN');
    });

    it('falls back to default 0.01 fixedLot with null rMultiple when SL is missing or wrong-side', () => {
      expect(DEFAULT_PAPER_FIXED_LOT).toBe('0.01');

      const missingSlPayload = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:105',
        symbol: 'XAUUSD',
        direction: 'BUY',
        entry: 2650,
        sl: null,
        tp: null,
        closePrice: 2670,
        outcome: 'TP',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T11:00:00.000Z',
      });

      const res = calculatePaperTrade(missingSlPayload, baseConfig);
      expect(res.volume).toBe('0.01');
      expect(res.stopLoss).toBeNull();
      expect(res.takeProfit).toBeNull();
      expect(res.initialStopLoss).toBeNull();
      expect(res.initialRiskAmount).toBeNull();
      expect(res.rMultiple).toBeNull();
      expect(res.grossPnl).toBe('19.75');
      expect(res.commission).toBe('-0.07');
      expect(res.netPnl).toBe('19.68');
      expect(res.warnings).toContain('MISSING_SL_FALLBACK_TO_FIXED_LOT');

      const wrongSideSlPayload = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:106',
        symbol: 'XAUUSD',
        direction: 'BUY',
        entry: 2650,
        sl: 2660, // wrong side for BUY
        closePrice: 2670,
        outcome: 'TP',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T11:00:00.000Z',
      });

      const wrongSlRes = calculatePaperTrade(wrongSideSlPayload, baseConfig);
      expect(wrongSlRes.volume).toBe('0.01');
      expect(wrongSlRes.rMultiple).toBeNull();
      expect(wrongSlRes.warnings).toContain('INVALID_SL_SIDE_IGNORED');
      expect(wrongSlRes.warnings).toContain('MISSING_SL_FALLBACK_TO_FIXED_LOT');
    });

    it('handles Breakeven (BE) with simulated friction and with zero friction', () => {
      const bePayload = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:107',
        symbol: 'XAUUSD',
        direction: 'BUY',
        entry: 2650,
        sl: 2640,
        outcome: 'BE',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T10:15:00.000Z',
      });

      const withFriction = calculatePaperTrade(bePayload, baseConfig);
      expect(withFriction.closePrice).toBe('2650');
      expect(withFriction.grossPnl).toBe('-2.50');
      expect(withFriction.commission).toBe('-0.70');
      expect(withFriction.netPnl).toBe('-3.20');
      expect(withFriction.rMultiple).toBe('-0.0320');

      const zeroFriction = calculatePaperTrade(bePayload, {
        ...baseConfig,
        xauSpreadPrice: '0',
        commissionPerLot: '0',
      });
      expect(zeroFriction.grossPnl).toBe('0.00');
      expect(zeroFriction.commission).toBe('0.00');
      expect(zeroFriction.netPnl).toBe('0.00');
      expect(zeroFriction.rMultiple).toBe('0.0000');

      // Blank string config must fall back to defaults (0.25 spread, 7 commission), never silently zero out
      const blankFriction = calculatePaperTrade(bePayload, {
        ...baseConfig,
        xauSpreadPrice: '',
        commissionPerLot: '   ',
      });
      expect(blankFriction.spreadCost).toBe('2.50');
      expect(blankFriction.commission).toBe('-0.70');
      expect(blankFriction.netPnl).toBe('-3.20');
    });

    it('computes Partial Close for 50% TP1 + 50% BE and 50% TP1 + 50% TP2 accurately', () => {
      const tp1BePayload = PaperSignalClosedSchema.parse({
        externalSignalId: 'SMC:201',
        symbol: 'XAU/USD',
        direction: 'BUY',
        entry: 2650,
        sl: 2640,
        tp: 2675,
        outcome: 'PARTIAL',
        partialCloses: [
          { ratio: 0.5, closePrice: 2660, label: 'TP1' },
          { ratio: 0.5, closePrice: 2650, label: 'BE' },
        ],
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T11:00:00.000Z',
      });

      const tp1Be = calculatePaperTrade(tp1BePayload, baseConfig);
      expect(tp1Be.volume).toBe('0.10');
      expect(tp1Be.closePrice).toBe('2655');
      expect(tp1Be.grossPnl).toBe('47.50');
      expect(tp1Be.commission).toBe('-0.70');
      expect(tp1Be.netPnl).toBe('46.80');
      expect(tp1Be.rMultiple).toBe('0.4680');

      const tp1Tp2Payload = PaperSignalClosedSchema.parse({
        externalSignalId: 'SMC:202',
        symbol: 'XAU/USD',
        direction: 'BUY',
        entry: 2650,
        sl: 2640,
        tp: 2675,
        outcome: 'PARTIAL',
        partialCloses: [
          { ratio: 0.5, closePrice: 2660, label: 'TP1' },
          { ratio: 0.5, closePrice: 2675, label: 'TP2' },
        ],
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T12:00:00.000Z',
      });

      const tp1Tp2 = calculatePaperTrade(tp1Tp2Payload, baseConfig);
      expect(tp1Tp2.volume).toBe('0.10');
      expect(tp1Tp2.closePrice).toBe('2667.5');
      expect(tp1Tp2.grossPnl).toBe('172.50');
      expect(tp1Tp2.commission).toBe('-0.70');
      expect(tp1Tp2.netPnl).toBe('171.80');
      expect(tp1Tp2.rMultiple).toBe('1.7180');
    });

    it('supports FIXED_LOT mode and throws when SL outcome lacks both closePrice and sl', () => {
      const fixedPayload = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:108',
        symbol: 'EURUSDm',
        direction: 'BUY',
        entry: '1.1000',
        sl: '1.0950',
        closePrice: '1.1050',
        outcome: 'TP',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T11:00:00.000Z',
      });

      const fixedRes = calculatePaperTrade(fixedPayload, {
        ...baseConfig,
        sizingMode: 'FIXED_LOT',
        fixedLot: '0.01',
      });
      expect(fixedRes.symbol).toBe('EURUSD');
      expect(fixedRes.volume).toBe('0.01');
      // 0.0050 * 100000 * 0.01 = 5.00; default EURUSD spread 0.00012 * 100000 * 0.01 = 0.12 -> gross 4.88
      // commission = -0.07 -> net = 4.81; risk = 0.0050 * 100000 * 0.01 = 5.00 -> R = 0.9620
      expect(fixedRes.grossPnl).toBe('4.88');
      expect(fixedRes.commission).toBe('-0.07');
      expect(fixedRes.netPnl).toBe('4.81');
      expect(fixedRes.rMultiple).toBe('0.9620');

      const missingExitSl = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:109',
        symbol: 'XAUUSD',
        direction: 'BUY',
        entry: 2650,
        sl: null,
        closePrice: null,
        outcome: 'SL',
        openedAt: '2026-05-04T10:00:00.000Z',
        closedAt: '2026-05-04T11:00:00.000Z',
      });
      expect(() => calculatePaperTrade(missingExitSl, baseConfig)).toThrow(/closePrice/i);
    });
  });

  describe('Luxon UTC+7 boundary & capital.util.ts reconciliation', () => {
    it('maps 00:00 Asia/Ho_Chi_Minh boundary accurately and rejects closedAt < openedAt', () => {
      const beforeMidnight = normalizePaperTimestamp('2026-05-04T16:59:59.000Z');
      expect(beforeMidnight.dateUtc7).toBe('2026-05-04');
      expect(beforeMidnight.isoUtc7).toBe('2026-05-04T23:59:59.000+07:00');

      const exactMidnight = normalizePaperTimestamp('2026-05-04T17:00:00.000Z');
      expect(exactMidnight.dateUtc7).toBe('2026-05-05');
      expect(exactMidnight.isoUtc7).toBe('2026-05-05T00:00:00.000+07:00');

      // Unix epoch in seconds (e.g. Telegram message.date) and ms must both map cleanly
      const midnightSec = Math.floor(Date.parse('2026-05-04T17:00:00.000Z') / 1000);
      expect(normalizePaperTimestamp(midnightSec).dateUtc7).toBe('2026-05-05');
      expect(normalizePaperTimestamp(midnightSec * 1000).dateUtc7).toBe('2026-05-05');
      expect(() => normalizePaperTimestamp(0)).toThrow(/Invalid timestamp/i);

      const inverted = PaperSignalClosedSchema.parse({
        externalSignalId: 'BB:110',
        symbol: 'XAUUSD',
        direction: 'BUY',
        entry: 2650,
        sl: 2640,
        closePrice: 2670,
        outcome: 'TP',
        openedAt: '2026-05-04T18:00:00.000Z',
        closedAt: '2026-05-04T17:00:00.000Z',
      });
      expect(() => calculatePaperTrade(inverted, baseConfig)).toThrow(/closedAt/i);
    });

    it('reconciles closed Paper Demo trade netPnl cleanly with untouched reconcileAccountCapital', () => {
      const trades = [
        calculatePaperTrade(
          PaperSignalClosedSchema.parse({
            externalSignalId: 'BB:201',
            symbol: 'XAUUSD',
            direction: 'BUY',
            entry: 2650,
            sl: 2640,
            closePrice: 2670,
            outcome: 'TP',
            openedAt: '2026-05-04T10:00:00.000Z',
            closedAt: '2026-05-04T11:00:00.000Z',
          }),
          baseConfig,
        ),
        calculatePaperTrade(
          PaperSignalClosedSchema.parse({
            externalSignalId: 'BB:202',
            symbol: 'XAUUSD',
            direction: 'SELL',
            entry: 2650,
            sl: 2660,
            closePrice: 2660,
            outcome: 'SL',
            openedAt: '2026-05-04T12:00:00.000Z',
            closedAt: '2026-05-04T12:30:00.000Z',
          }),
          baseConfig,
        ),
        calculatePaperTrade(
          PaperSignalClosedSchema.parse({
            externalSignalId: 'SMC:203',
            symbol: 'XAUUSD',
            direction: 'BUY',
            entry: 2650,
            sl: 2640,
            outcome: 'PARTIAL',
            partialCloses: [
              { ratio: 0.5, closePrice: 2660 },
              { ratio: 0.5, closePrice: 2650 },
            ],
            openedAt: '2026-05-04T16:45:00.000Z',
            closedAt: '2026-05-04T17:15:00.000Z',
          }),
          baseConfig,
        ),
      ];

      const totalNetPnl = trades.reduce((acc, t) => acc.plus(t.netPnl), new Decimal(0));
      expect(totalNetPnl.toFixed(2)).toBe('140.40');

      const reconciled = reconcileAccountCapital({
        initialBalance: '10000.00',
        storedLiveBalance: null,
        storedLiveEquity: null,
        allTimeClosedNetPnl: totalNetPnl.toFixed(2),
      });

      expect(reconciled).toEqual({
        initialBalance: '10000.00',
        currentBalance: '10140.40',
        currentEquity: '10140.40',
        baseBalanceBeforeTrades: '10000.00',
        netPnl: '140.40',
        hasLiveSnapshot: false,
      });
    });
  });
});
