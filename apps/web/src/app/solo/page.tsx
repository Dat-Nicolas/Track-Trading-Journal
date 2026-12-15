'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, LogIn, Plus, Swords, Trophy, Users, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, soloToken, type SoloListItemDto, type SoloMode } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';

const DURATIONS = [
  { labelVi: '15p', labelEn: '15m', minutes: 15 },
  { labelVi: '1h', labelEn: '1h', minutes: 60 },
  { labelVi: '4h', labelEn: '4h', minutes: 240 },
  { labelVi: '1 ngày', labelEn: '1 day', minutes: 1440 },
  { labelVi: '3 ngày', labelEn: '3 days', minutes: 4320 },
  { labelVi: '7 ngày', labelEn: '7 days', minutes: 10080 },
  { labelVi: '1 tháng', labelEn: '1 month', minutes: 43200 },
];

const FFA_COUNTS = [2, 3, 4, 5, 6, 8, 10];
const CAPITAL_PRESETS = ['100', '500', '1000'];

const STATUS_LABEL_VI = { WAITING: 'Đang chờ', ACTIVE: 'Đang đấu', COMPLETED: 'Đã chốt' } as const;
const STATUS_LABEL_EN = { WAITING: 'Waiting', ACTIVE: 'Live', COMPLETED: 'Completed' } as const;

function modeBadgeLabel(c: Pick<SoloListItemDto, 'mode' | 'maxPlayers' | 'teamSize'>) {
  if (c.mode === 'TEAM') return `${c.teamSize}v${c.teamSize}`;
  return c.maxPlayers === 2 ? '1v1' : `1v${c.maxPlayers - 1}`;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-fg-muted">{label}</span>
      {children}
    </label>
  );
}

export default function SoloPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { locale } = usePreferences();
  const vi = locale === 'vi';
  const statusLabel = vi ? STATUS_LABEL_VI : STATUS_LABEL_EN;
  const [list, setList] = React.useState<SoloListItemDto[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [joinCode, setJoinCode] = React.useState('');
  const [form, setForm] = React.useState<{
    hostName: string;
    title: string;
    mode: SoloMode;
    maxPlayers: number;
    teamSize: number;
    durationMinutes: number;
    startingCapital: string;
    stakeAmount: string;
    stakeUnit: string;
  }>({
    hostName: '',
    title: '',
    mode: 'FFA',
    maxPlayers: 2,
    teamSize: 1,
    durationMinutes: 60,
    startingCapital: '1000',
    stakeAmount: '2',
    stakeUnit: 'đồng',
  });

  React.useEffect(() => {
    api.getSoloList().then(setList, (e: Error) => setError(e.message));
  }, []);

  React.useEffect(() => {
    if (user?.name) {
      setForm((f) => (f.hostName ? f : { ...f, hostName: user.name }));
    }
  }, [user?.name]);

  React.useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const selectFormat = (preset: 'FFA' | '2V2' | '3V3') => {
    if (preset === '2V2') {
      setForm((f) => ({ ...f, mode: 'TEAM', teamSize: 2, maxPlayers: 4 }));
    } else if (preset === '3V3') {
      setForm((f) => ({ ...f, mode: 'TEAM', teamSize: 3, maxPlayers: 6 }));
    } else {
      setForm((f) => ({
        ...f,
        mode: 'FFA',
        teamSize: 1,
        maxPlayers: f.mode === 'FFA' ? f.maxPlayers : 2,
      }));
    }
  };

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { code, token } = await api.createSolo(form);
      soloToken.set(code, token);
      router.push(`/solo/${code}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (code.length === 6) router.push(`/solo/${code}`);
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-fg">
          <Swords className="h-5 w-5 text-indigo-500" /> Solo &amp; Team Trading
        </h1>
        <p className="mt-1 text-sm text-fg-muted">
          {vi
            ? 'Đánh vàng (XAU/USD) giá thật realtime bằng tiền demo — hỗ trợ đấu tự do 1 vs N hoặc đấu đội 2v2, 3v3. Hết giờ ai / đội nào % ROI cao hơn thì thắng.'
            : 'Paper-trade live XAU/USD gold prices in real time — supports free-for-all 1 vs N or 2v2 / 3v3 team battles. Highest % ROI at expiry wins.'}
        </p>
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
            aria-label={vi ? 'Đóng thông báo' : 'Dismiss notification'}
            onClick={() => setError(null)}
            className="rounded p-0.5 text-fg-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle>{vi ? 'Tạo kèo mới' : 'Create new match'}</CardTitle>
            <CardDescription>
              {vi
                ? 'Tạo xong gửi mã 6 ký tự cho bạn bè. Đủ người phòng tự chạy (hoặc chủ phòng bấm bắt đầu sớm).'
                : 'Share the 6-character room code with friends. The match auto-starts when full (or host can start early).'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
              <Field label={vi ? 'Biệt danh' : 'Nickname'}>
                <Input
                  required
                  maxLength={40}
                  value={form.hostName}
                  onChange={(e) => set('hostName', e.target.value)}
                  placeholder={vi ? 'Nhập biệt danh' : 'Enter nickname'}
                />
              </Field>
              <Field label={vi ? 'Tên kèo (tuỳ chọn)' : 'Match title (optional)'}>
                <Input
                  maxLength={100}
                  value={form.title}
                  onChange={(e) => set('title', e.target.value)}
                  placeholder={vi ? 'VD: Kèo vàng tối thứ 6' : 'e.g. Friday night gold duel'}
                />
              </Field>

              {/* Chế độ đấu: 1 vs N / Team 2v2 / Team 3v3 */}
              <div className="space-y-2 sm:col-span-2">
                <span className="text-xs font-medium text-fg-muted">
                  {vi ? 'Chế độ đấu' : 'Match mode'}
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={form.mode === 'FFA'}
                    onClick={() => selectFormat('FFA')}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors',
                      form.mode === 'FFA'
                        ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-600 dark:text-indigo-200'
                        : 'border-border text-fg-muted hover:text-fg',
                    )}
                  >
                    <Swords className="h-3.5 w-3.5" />
                    {vi ? '1 vs N (Tự do)' : '1 vs N (Free-for-All)'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={form.mode === 'TEAM' && form.teamSize === 2}
                    onClick={() => selectFormat('2V2')}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors',
                      form.mode === 'TEAM' && form.teamSize === 2
                        ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-600 dark:text-indigo-200'
                        : 'border-border text-fg-muted hover:text-fg',
                    )}
                  >
                    <Users className="h-3.5 w-3.5" />
                    Team 2 vs 2
                  </button>
                  <button
                    type="button"
                    aria-pressed={form.mode === 'TEAM' && form.teamSize === 3}
                    onClick={() => selectFormat('3V3')}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors',
                      form.mode === 'TEAM' && form.teamSize === 3
                        ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-600 dark:text-indigo-200'
                        : 'border-border text-fg-muted hover:text-fg',
                    )}
                  >
                    <Users className="h-3.5 w-3.5" />
                    Team 3 vs 3
                  </button>
                </div>

                {form.mode === 'FFA' && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="mr-1 text-xs text-fg-muted">
                      {vi ? 'Số người (mặc định 2):' : 'Players (default 2):'}
                    </span>
                    {FFA_COUNTS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={form.maxPlayers === n}
                        onClick={() => set('maxPlayers', n)}
                        className={cn(
                          'font-num h-7 min-w-[36px] rounded-md border px-2 text-xs font-medium transition-colors',
                          form.maxPlayers === n
                            ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-600 dark:text-indigo-200'
                            : 'border-border text-fg-muted hover:text-fg',
                        )}
                      >
                        {n === 2 ? '2 (1v1)' : vi ? `${n} người` : `${n} players`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Field label={vi ? 'Vốn demo mỗi người (USD)' : 'Demo capital per player (USD)'}>
                  <Input
                    required
                    inputMode="decimal"
                    value={form.startingCapital}
                    onChange={(e) => set('startingCapital', e.target.value)}
                    className="sm:max-w-xs"
                  />
                </Field>
                <div className="flex flex-wrap gap-2">
                  {CAPITAL_PRESETS.map((cap) => (
                    <button
                      key={cap}
                      type="button"
                      aria-pressed={form.startingCapital === cap}
                      onClick={() => set('startingCapital', cap)}
                      className={cn(
                        'font-num h-7 rounded-md border px-2.5 text-xs font-medium transition-colors',
                        form.startingCapital === cap
                          ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-600 dark:text-indigo-200'
                          : 'border-border text-fg-muted hover:text-fg',
                      )}
                    >
                      ${Number(cap).toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-fg-muted">
                  {vi ? 'Thời gian đấu' : 'Duration'}
                </span>
                <div className="flex flex-wrap gap-2">
                  {DURATIONS.map((d) => (
                    <button
                      key={d.minutes}
                      type="button"
                      aria-pressed={form.durationMinutes === d.minutes}
                      onClick={() => set('durationMinutes', d.minutes)}
                      className={cn(
                        'h-8 rounded-md border px-3 text-xs font-medium transition-colors',
                        form.durationMinutes === d.minutes
                          ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-500 dark:text-indigo-200'
                          : 'border-border text-fg-muted hover:text-fg',
                      )}
                    >
                      {vi ? d.labelVi : d.labelEn}
                    </button>
                  ))}
                </div>
              </div>
              <Field label={vi ? 'Mức cược' : 'Stake amount'}>
                <Input
                  required
                  inputMode="decimal"
                  value={form.stakeAmount}
                  onChange={(e) => set('stakeAmount', e.target.value)}
                />
              </Field>
              <Field label={vi ? 'Đơn vị cược' : 'Stake unit'}>
                <Input
                  required
                  maxLength={20}
                  value={form.stakeUnit}
                  onChange={(e) => set('stakeUnit', e.target.value)}
                />
              </Field>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={busy}>
                  <Plus className="h-4 w-4" /> {vi ? 'Tạo phòng' : 'Create room'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{vi ? 'Vào phòng bằng mã' : 'Join by room code'}</CardTitle>
            <CardDescription>
              {vi ? 'Nhập mã 6 ký tự bạn bè gửi.' : 'Enter the 6-character code shared by a friend.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleJoin} className="flex gap-2">
              <Input
                aria-label={vi ? 'Mã phòng' : 'Room code'}
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="XK92A4"
                className="font-num tracking-[0.3em]"
              />
              <Button type="submit" disabled={joinCode.trim().length !== 6}>
                <LogIn className="h-4 w-4" /> {vi ? 'Vào' : 'Join'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{vi ? 'Các kèo' : 'Recent matches'}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {list.length === 0 && (
            <p className="text-sm text-fg-muted">
              {vi ? 'Chưa có kèo nào.' : 'No matches yet.'}
            </p>
          )}
          {list.map((c) => {
            const winner = c.participants.find((p) => p.id === c.winnerId);
            const playersSummary =
              c.mode === 'TEAM'
                ? `${c.participants
                    .filter((p) => p.team === 1)
                    .map((p) => p.displayName)
                    .join(', ') || 'Team A'} vs ${c.participants
                    .filter((p) => p.team === 2)
                    .map((p) => p.displayName)
                    .join(', ') || 'Team B'}`
                : c.participants.map((p) => p.displayName).join(' vs ') || '—';

            const drawLabel = vi ? 'Hoà' : 'Draw';
            const resultLabel =
              c.mode === 'TEAM'
                ? c.winnerTeam === 1
                  ? 'Team A'
                  : c.winnerTeam === 2
                    ? 'Team B'
                    : drawLabel
                : winner
                  ? winner.displayName
                  : drawLabel;

            return (
              <Link
                key={c.code}
                href={`/solo/${c.code}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border px-3 py-2.5 text-sm transition-colors hover:border-border-strong"
              >
                <span className="font-num font-semibold text-fg">#{c.code}</span>
                <Badge variant="default">{modeBadgeLabel(c)}</Badge>
                <Badge variant={c.status === 'ACTIVE' ? 'profit' : 'secondary'}>
                  {statusLabel[c.status]} · {c.participants.length}/{c.maxPlayers}
                </Badge>
                <span className="text-fg-secondary">{playersSummary}</span>
                <span className="text-fg-muted">
                  {vi ? 'Vốn' : 'Cap'} ${Number(c.startingCapital).toLocaleString()} ·{' '}
                  {vi ? 'Cược' : 'Stake'} {Number(c.stakeAmount)} {c.stakeUnit}
                </span>
                {c.status === 'COMPLETED' && (
                  <span className="ml-auto flex items-center gap-1 text-amber-600 dark:text-amber-300">
                    <Trophy className="h-3.5 w-3.5" /> {resultLabel}
                  </span>
                )}
              </Link>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
