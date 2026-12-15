import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SoloMode, SoloRole, SoloStatus, TradeDirection } from '@prisma/client';
import { randomBytes, randomInt } from 'crypto';
import Decimal from 'decimal.js';
import {
  CreateSoloChallengeInput,
  JoinSoloChallengeInput,
  SoloOrderInput,
} from '@trackdailytrade/shared';
import { formatMoney } from '../common/decimal.util';
import { PrismaService } from '../prisma/prisma.service';
import { getCandles, getGoldPrice, hitLevel, marginFor, positionPnl } from './gold';
import { pickWinnerIndex, pickWinningTeam, scoreTrades } from './solo.scoring';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const withPlayers = {
  participants: { orderBy: { createdAt: 'asc' }, include: { positions: { orderBy: { openTime: 'asc' } } } },
} satisfies Prisma.SoloChallengeInclude;

type Room = Prisma.SoloChallengeGetPayload<{ include: typeof withPlayers }>;
type Position = Room['participants'][number]['positions'][number];

const d = (v: Prisma.Decimal | null) => (v === null ? null : new Decimal(v.toString()));

@Injectable()
export class SoloService {
  /** Mốc đã quét nến SL/TP tới đâu cho từng phòng (mất khi restart thì quét lại từ đầu, vẫn đúng). */
  private candleCheckedUntil = new Map<string, number>();

  constructor(private readonly prisma: PrismaService) {}

  private newCode() {
    return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  }

  private newToken() {
    return randomBytes(24).toString('hex');
  }

  private async load(code: string): Promise<Room> {
    const c = await this.prisma.soloChallenge.findUnique({ where: { code: code.toUpperCase() }, include: withPlayers });
    if (!c) throw new NotFoundException(`Không tìm thấy phòng ${code}`);
    return c;
  }

  private me(room: Room, token?: string) {
    const p = token ? room.participants.find((x) => x.token === token) : undefined;
    if (!p) throw new ForbiddenException('Bạn không phải người chơi trong phòng này');
    return p;
  }

  async create(input: CreateSoloChallengeInput) {
    const mode = input.mode === 'TEAM' ? SoloMode.TEAM : SoloMode.FFA;
    const teamSize = mode === SoloMode.TEAM ? (input.teamSize === 3 ? 3 : 2) : 1;
    const maxPlayers =
      mode === SoloMode.TEAM ? teamSize * 2 : Math.min(Math.max(input.maxPlayers ?? 2, 2), 10);

    for (let attempt = 0; attempt < 5; attempt++) {
      const token = this.newToken();
      try {
        const created = await this.prisma.soloChallenge.create({
          data: {
            code: this.newCode(),
            title: input.title || null,
            mode,
            maxPlayers,
            teamSize,
            durationMinutes: input.durationMinutes,
            startingCapital: new Prisma.Decimal(input.startingCapital),
            stakeAmount: new Prisma.Decimal(input.stakeAmount),
            stakeUnit: input.stakeUnit,
            participants: {
              create: {
                displayName: input.hostName,
                role: SoloRole.HOST,
                team: mode === SoloMode.TEAM ? 1 : null,
                token,
              },
            },
          },
        });
        return { code: created.code, token };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
        throw err;
      }
    }
    throw new ConflictException('Không sinh được mã phòng, thử lại');
  }

  /** Người chơi vào phòng; khi đủ số người tối đa thì tự động bắt đầu tính giờ ngay. */
  async join(code: string, input: JoinSoloChallengeInput) {
    const c = await this.load(code);
    const token = this.newToken();

    await this.prisma.$transaction(async (tx) => {
      const fresh = await tx.soloChallenge.findUnique({
        where: { id: c.id },
        include: { participants: true },
      });
      if (!fresh || fresh.status !== SoloStatus.WAITING) {
        throw new BadRequestException('Phòng đã bắt đầu hoặc đã kết thúc');
      }
      if (fresh.participants.length >= fresh.maxPlayers) {
        throw new BadRequestException('Phòng đã đủ người');
      }

      let assignedTeam: number | null = null;
      if (fresh.mode === SoloMode.TEAM) {
        const t1Count = fresh.participants.filter((p) => p.team === 1).length;
        const t2Count = fresh.participants.filter((p) => p.team === 2).length;
        if (input.team === 1 || input.team === 2) {
          const targetCount = input.team === 1 ? t1Count : t2Count;
          if (targetCount >= fresh.teamSize) {
            throw new BadRequestException(`Team ${input.team === 1 ? 'A' : 'B'} đã đủ ${fresh.teamSize} người`);
          }
          assignedTeam = input.team;
        } else {
          assignedTeam = t2Count < fresh.teamSize && t2Count <= t1Count ? 2 : 1;
        }
      }

      await tx.soloParticipant.create({
        data: {
          challengeId: fresh.id,
          displayName: input.displayName,
          role: SoloRole.GUEST,
          team: assignedTeam,
          token,
        },
      });

      const nextTotal = fresh.participants.length + 1;
      if (nextTotal >= fresh.maxPlayers) {
        const startTime = new Date();
        const endTime = new Date(startTime.getTime() + fresh.durationMinutes * 60_000);
        await tx.soloChallenge.updateMany({
          where: { id: fresh.id, status: SoloStatus.WAITING },
          data: { status: SoloStatus.ACTIVE, startTime, endTime },
        });
      }
    });

    return { code: c.code, token };
  }

  /** Host có thể bấm bắt đầu sớm khi đã có tối thiểu 2 người (hoặc mỗi team >= 1 người). */
  async startEarly(code: string, token?: string) {
    const c = await this.load(code);
    if (this.me(c, token).role !== SoloRole.HOST) {
      throw new ForbiddenException('Chỉ chủ phòng được bắt đầu sớm');
    }
    if (c.status !== SoloStatus.WAITING) {
      throw new BadRequestException('Phòng đã bắt đầu hoặc kết thúc');
    }
    if (c.participants.length < 2) {
      throw new BadRequestException('Cần ít nhất 2 người chơi để bắt đầu');
    }
    if (c.mode === SoloMode.TEAM) {
      const t1 = c.participants.filter((p) => p.team === 1).length;
      const t2 = c.participants.filter((p) => p.team === 2).length;
      if (t1 < 1 || t2 < 1) {
        throw new BadRequestException('Cả Team A và Team B đều cần ít nhất 1 người để bắt đầu');
      }
    }
    const startTime = new Date();
    const endTime = new Date(startTime.getTime() + c.durationMinutes * 60_000);
    await this.prisma.soloChallenge.updateMany({
      where: { id: c.id, status: SoloStatus.WAITING },
      data: { status: SoloStatus.ACTIVE, startTime, endTime },
    });
    return this.scoreboard(code, token);
  }

  async cancel(code: string, token?: string) {
    const c = await this.load(code);
    if (this.me(c, token).role !== SoloRole.HOST) throw new ForbiddenException('Chỉ host được huỷ phòng');
    if (c.status !== SoloStatus.WAITING) throw new BadRequestException('Chỉ huỷ được phòng đang chờ');
    await this.prisma.soloChallenge.delete({ where: { id: c.id } });
    return { deleted: true, code: c.code };
  }

  // ---------- Khớp lệnh ----------

  private async closePosition(p: Position, price: Decimal, at: Date, reason: string) {
    const pnl = positionPnl(p.side, p.lots.toString(), p.entryPrice.toString(), price);
    // closeTime: null trong where → không bao giờ đóng 1 lệnh 2 lần.
    await this.prisma.soloPosition.updateMany({
      where: { id: p.id, closeTime: null },
      data: { exitPrice: new Prisma.Decimal(price.toFixed(4)), closeTime: at, closeReason: reason, netPnl: new Prisma.Decimal(formatMoney(pnl)) },
    });
  }

  /**
   * Cập nhật trạng thái phòng: SL/TP theo nến 1 phút + giá hiện tại, cháy tài khoản, hết giờ thì đóng hết & chốt sổ.
   * Gọi ở mọi request đọc/ghi nên không cần cron.
   */
  private async sync(room: Room): Promise<{ room: Room; price: Decimal }> {
    const price = await getGoldPrice();
    if (room.status !== SoloStatus.ACTIVE || !room.endTime) return { room, price };

    const now = new Date();
    const expired = room.endTime <= now;
    const until = expired ? room.endTime : now;
    const open = room.participants.flatMap((p) => p.positions.filter((x) => !x.closeTime));

    // 1) SL/TP chạm trong lúc không ai mở web: quét nến 1 phút.
    const withLevels = open.filter((p) => p.stopLoss || p.takeProfit);
    const closedIds = new Set<string>();
    if (withLevels.length) {
      const from = Math.max(
        Math.min(...withLevels.map((p) => p.openTime.getTime())),
        this.candleCheckedUntil.get(room.id) ?? 0,
      );
      const candles = await getCandles(from, until.getTime());
      for (const p of withLevels) {
        // Bỏ nến chứa thời điểm vào lệnh: giá trước lúc vào không được tính.
        for (const k of candles) {
          if (k.openTime <= p.openTime.getTime()) continue;
          const hit = hitLevel({ side: p.side, stopLoss: d(p.stopLoss), takeProfit: d(p.takeProfit) }, k.high, k.low);
          if (hit) {
            await this.closePosition(p, hit.price, new Date(Math.min(k.openTime + 60_000, until.getTime())), hit.reason);
            closedIds.add(p.id);
            break;
          }
        }
      }
      // Nến cuối có thể chưa đóng → lần sau quét lại từ đầu nến đó.
      if (candles.length) this.candleCheckedUntil.set(room.id, candles[candles.length - 1].openTime);
    }

    // 2) Giá hiện tại chạm SL/TP (chỉ khi kèo còn chạy).
    if (!expired) {
      for (const p of withLevels) {
        if (closedIds.has(p.id)) continue;
        const hit = hitLevel({ side: p.side, stopLoss: d(p.stopLoss), takeProfit: d(p.takeProfit) }, price, price);
        if (hit) {
          await this.closePosition(p, hit.price, now, hit.reason);
          closedIds.add(p.id);
        }
      }
    }

    // 3) Hết giờ: đóng tất cả lệnh còn lại ở giá lúc endTime. 4) Equity <= 0: cháy tài khoản.
    let exitPrice = price;
    if (expired && now.getTime() - room.endTime.getTime() > 60_000) {
      const k = await getCandles(room.endTime.getTime() - 60_000, room.endTime.getTime());
      if (k.length) exitPrice = k[k.length - 1].close;
    }
    const capital = new Decimal(room.startingCapital.toString());
    for (const pl of room.participants) {
      const stillOpen = pl.positions.filter((x) => !x.closeTime && !closedIds.has(x.id));
      if (!stillOpen.length) continue;
      if (expired) {
        for (const p of stillOpen) await this.closePosition(p, exitPrice, room.endTime, 'TIME');
        continue;
      }
      const fresh = await this.prisma.soloPosition.findMany({ where: { participantId: pl.id, closeTime: { not: null } } });
      const realized = fresh.reduce((s, x) => s.plus(x.netPnl!.toString()), new Decimal(0));
      const floating = stillOpen.reduce((s, x) => s.plus(positionPnl(x.side, x.lots.toString(), x.entryPrice.toString(), price)), new Decimal(0));
      if (capital.plus(realized).plus(floating).lte(0)) {
        for (const p of stillOpen) await this.closePosition(p, price, now, 'STOP_OUT');
      }
    }

    if (expired) await this.settle(room.id);
    return { room: await this.load(room.code), price };
  }

  private computeTeamSummaries(
    room: Room,
    players: Array<{
      pl: Room['participants'][number];
      st: { equity: Decimal };
      score: ReturnType<typeof scoreTrades>;
    }>,
  ) {
    if (room.mode !== SoloMode.TEAM) return [];
    const perPlayerCap = new Decimal(room.startingCapital.toString());
    return ([1, 2] as const).map((teamNum) => {
      const members = players.filter((x) => x.pl.team === teamNum);
      const netPnl = members.reduce((s, x) => s.plus(x.score.netPnl), new Decimal(0));
      const equity = members.reduce((s, x) => s.plus(x.st.equity), new Decimal(0));
      const totalCapital = perPlayerCap.mul(Math.max(members.length, 1));
      const roiPct = members.length
        ? netPnl.div(totalCapital).mul(100).toDecimalPlaces(4)
        : new Decimal(0);
      return {
        team: teamNum,
        name: teamNum === 1 ? 'Team A' : 'Team B',
        netPnl: formatMoney(netPnl),
        roiPct: roiPct.toDecimalPlaces(2).toNumber(),
        roiDecimal: roiPct,
        equity: formatMoney(equity),
        memberCount: members.length,
      };
    });
  }

  private async settle(challengeId: string) {
    const room = await this.prisma.soloChallenge.findUniqueOrThrow({ where: { id: challengeId }, include: withPlayers });
    if (room.status !== SoloStatus.ACTIVE || room.participants.length < 2 || !room.startTime) return;
    const scores = room.participants.map((p) =>
      scoreTrades(
        p.positions.filter((x) => x.closeTime).map((x) => ({ closeTime: x.closeTime!, netPnl: x.netPnl!.toString() })),
        room.startingCapital.toString(),
        room.startTime!,
      ),
    );

    let winnerId: string | null = null;
    let winnerTeam: number | null = null;
    if (room.mode === SoloMode.TEAM) {
      const cap = new Decimal(room.startingCapital.toString());
      const teamRoi = (t: 1 | 2) => {
        const idxs = room.participants
          .map((p, i) => (p.team === t ? i : -1))
          .filter((i) => i >= 0);
        if (!idxs.length) return new Decimal(0);
        const sumPnl = idxs.reduce((s, i) => s.plus(scores[i].netPnl), new Decimal(0));
        return sumPnl.div(cap.mul(idxs.length)).mul(100).toDecimalPlaces(4);
      };
      winnerTeam = pickWinningTeam(teamRoi(1), teamRoi(2));
    } else {
      const w = pickWinnerIndex(scores);
      winnerId = w === null ? null : room.participants[w].id;
    }

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.soloChallenge.updateMany({
        where: { id: room.id, status: SoloStatus.ACTIVE },
        data: { status: SoloStatus.COMPLETED, settledAt: new Date(), winnerId, winnerTeam },
      });
      if (count === 0) return; // request khác đã chốt rồi
      for (let i = 0; i < room.participants.length; i++) {
        await tx.soloParticipant.update({
          where: { id: room.participants[i].id },
          data: {
            finalNetPnl: new Prisma.Decimal(formatMoney(scores[i].netPnl)),
            finalRoiPct: new Prisma.Decimal(scores[i].roiPct.toFixed(4)),
          },
        });
      }
    });
    this.candleCheckedUntil.delete(room.id);
  }

  private accountState(room: Room, pl: Room['participants'][number], price: Decimal) {
    const capital = new Decimal(room.startingCapital.toString());
    let realized = new Decimal(0);
    let floating = new Decimal(0);
    let usedMargin = new Decimal(0);
    for (const x of pl.positions) {
      if (x.closeTime) realized = realized.plus(x.netPnl!.toString());
      else {
        floating = floating.plus(positionPnl(x.side, x.lots.toString(), x.entryPrice.toString(), price));
        usedMargin = usedMargin.plus(marginFor(x.lots.toString(), x.entryPrice.toString()));
      }
    }
    const equity = capital.plus(realized).plus(floating);
    return { realized, floating, equity, usedMargin, freeMargin: equity.minus(usedMargin) };
  }

  async placeOrder(code: string, token: string | undefined, input: SoloOrderInput) {
    const { room, price } = await this.sync(await this.load(code));
    const me = this.me(room, token);
    if (room.status !== SoloStatus.ACTIVE || !room.endTime || room.endTime <= new Date()) {
      throw new BadRequestException('Kèo chưa bắt đầu hoặc đã kết thúc');
    }
    const sl = input.stopLoss ? new Decimal(input.stopLoss) : null;
    const tp = input.takeProfit ? new Decimal(input.takeProfit) : null;
    const buy = input.side === 'BUY';
    if (sl && (buy ? sl.gte(price) : sl.lte(price))) throw new BadRequestException(`SL phải ${buy ? 'dưới' : 'trên'} giá hiện tại ${price.toFixed(2)}`);
    if (tp && (buy ? tp.lte(price) : tp.gte(price))) throw new BadRequestException(`TP phải ${buy ? 'trên' : 'dưới'} giá hiện tại ${price.toFixed(2)}`);

    const need = marginFor(input.lots, price);
    const { freeMargin } = this.accountState(room, me, price);
    if (need.gt(freeMargin)) {
      throw new BadRequestException(`Không đủ ký quỹ: cần $${need.toFixed(2)}, còn $${Decimal.max(freeMargin, 0).toFixed(2)}`);
    }
    await this.prisma.soloPosition.create({
      data: {
        participantId: me.id,
        side: input.side as TradeDirection,
        lots: new Prisma.Decimal(input.lots),
        entryPrice: new Prisma.Decimal(price.toFixed(4)),
        stopLoss: sl ? new Prisma.Decimal(sl.toFixed(4)) : null,
        takeProfit: tp ? new Prisma.Decimal(tp.toFixed(4)) : null,
      },
    });
    return this.scoreboard(code, token);
  }

  async closeManually(code: string, token: string | undefined, positionId: string) {
    const { room, price } = await this.sync(await this.load(code));
    const me = this.me(room, token);
    const p = me.positions.find((x) => x.id === positionId);
    if (!p) throw new NotFoundException('Không tìm thấy lệnh');
    if (!p.closeTime) await this.closePosition(p, price, new Date(), 'MANUAL');
    return this.scoreboard(code, token);
  }

  async closeBulk(code: string, token: string | undefined, mode: 'ALL' | 'PROFIT' | 'LOSS') {
    const { room, price } = await this.sync(await this.load(code));
    const me = this.me(room, token);
    if (room.status !== SoloStatus.ACTIVE) {
      return this.scoreboard(code, token);
    }

    const now = new Date();
    const openPositions = me.positions.filter((x) => !x.closeTime);
    for (const p of openPositions) {
      const pnl = positionPnl(p.side, p.lots.toString(), p.entryPrice.toString(), price);
      const match =
        mode === 'ALL' ||
        (mode === 'PROFIT' && pnl.gt(0)) ||
        (mode === 'LOSS' && pnl.lt(0));
      if (match) {
        await this.closePosition(p, price, now, 'MANUAL');
      }
    }
    return this.scoreboard(code, token);
  }

  // ---------- Đọc ----------

  async scoreboard(code: string, token?: string) {
    const { room, price } = await this.sync(await this.load(code));
    const now = new Date();
    const live = room.status === SoloStatus.ACTIVE;

    const players = room.participants.map((pl) => {
      const st = this.accountState(room, pl, price);
      const score = scoreTrades(
        pl.positions.filter((x) => x.closeTime).map((x) => ({ closeTime: x.closeTime!, netPnl: x.netPnl!.toString() })),
        room.startingCapital.toString(),
        room.startTime ?? now,
        live && room.startTime ? { pnl: st.floating, at: now } : undefined,
      );
      return { pl, st, score };
    });
    const leaderIdx = players.length >= 2 ? pickWinnerIndex(players.map((p) => p.score)) : null;
    const teamsRaw = this.computeTeamSummaries(room, players);
    const leaderTeam =
      teamsRaw.length === 2 ? pickWinningTeam(teamsRaw[0].roiDecimal, teamsRaw[1].roiDecimal) : null;

    const youId = room.participants.find((p) => token && p.token === token)?.id ?? null;

    return {
      code: room.code,
      title: room.title,
      status: room.status,
      mode: room.mode,
      maxPlayers: room.maxPlayers,
      teamSize: room.teamSize,
      durationMinutes: room.durationMinutes,
      startTime: room.startTime?.toISOString() ?? null,
      endTime: room.endTime?.toISOString() ?? null,
      serverTime: now.toISOString(),
      price: price.toFixed(2),
      startingCapital: formatMoney(new Decimal(room.startingCapital.toString())),
      stakeAmount: formatMoney(new Decimal(room.stakeAmount.toString())),
      stakeUnit: room.stakeUnit,
      winnerId: room.winnerId,
      winnerTeam: room.winnerTeam,
      leaderId: leaderIdx === null ? null : players[leaderIdx].pl.id,
      leaderTeam,
      youId,
      teams: teamsRaw.map(({ roiDecimal: _ignored, ...rest }) => rest),
      participants: players.map(({ pl, st, score }) => {
        // Khi kèo đang đấu (ACTIVE), ẩn danh sách lệnh của đối thủ để mỗi người đánh độc lập.
        // Hết giờ (COMPLETED) mới mở toàn bộ lịch sử lệnh các bên để đối chiếu minh bạch.
        const canSeePositions = !live || pl.id === youId;
        const openCount = pl.positions.filter((x) => !x.closeTime).length;
        return {
          id: pl.id,
          displayName: pl.displayName,
          role: pl.role,
          team: pl.team,
          netPnl: formatMoney(score.netPnl),
          roiPct: score.roiPct.toDecimalPlaces(2).toNumber(),
          equity: formatMoney(st.equity),
          floatingPnl: formatMoney(st.floating),
          freeMargin: formatMoney(st.freeMargin),
          tradeCount: score.tradeCount,
          openCount,
          winRate: score.winRate,
          maxDrawdownPct: score.maxDrawdownPct,
          curve: score.curve,
          positions: canSeePositions
            ? pl.positions.map((x) => ({
                id: x.id,
                side: x.side,
                lots: x.lots.toString(),
                entryPrice: x.entryPrice.toFixed(2),
                stopLoss: x.stopLoss?.toFixed(2) ?? null,
                takeProfit: x.takeProfit?.toFixed(2) ?? null,
                openTime: x.openTime.toISOString(),
                exitPrice: x.exitPrice?.toFixed(2) ?? null,
                closeTime: x.closeTime?.toISOString() ?? null,
                closeReason: x.closeReason,
                netPnl: x.closeTime
                  ? formatMoney(new Decimal(x.netPnl!.toString()))
                  : formatMoney(positionPnl(x.side, x.lots.toString(), x.entryPrice.toString(), price)),
              }))
            : [],
        };
      }),
    };
  }

  async list() {
    const expired = await this.prisma.soloChallenge.findMany({
      where: { status: SoloStatus.ACTIVE, endTime: { lte: new Date() } },
      include: withPlayers,
    });
    for (const r of expired) await this.sync(r);

    const rows = await this.prisma.soloChallenge.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { participants: { orderBy: { createdAt: 'asc' } } },
    });
    return rows.map((c) => ({
      code: c.code,
      title: c.title,
      status: c.status,
      mode: c.mode,
      maxPlayers: c.maxPlayers,
      teamSize: c.teamSize,
      startTime: c.startTime?.toISOString() ?? null,
      endTime: c.endTime?.toISOString() ?? null,
      startingCapital: formatMoney(new Decimal(c.startingCapital.toString())),
      stakeAmount: formatMoney(new Decimal(c.stakeAmount.toString())),
      stakeUnit: c.stakeUnit,
      winnerId: c.winnerId,
      winnerTeam: c.winnerTeam,
      participants: c.participants.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        role: p.role,
        team: p.team,
        finalRoiPct: p.finalRoiPct?.toString() ?? null,
      })),
    }));
  }
}
