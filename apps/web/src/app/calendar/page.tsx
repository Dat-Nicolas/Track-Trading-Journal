'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CalendarDaySummary } from '@trackdailytrade/shared';
import { formatMonthParam, PnlCalendarCard } from '@/components/calendar/pnl-calendar-card';
import { useGlobalFilters } from '@/components/layout/filter-context';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { getShortTimezoneLabel } from '@/lib/format';
import { usePreferences } from '@/lib/preferences-context';

export default function CalendarPage() {
  const router = useRouter();
  const { t } = usePreferences();
  const { filters, refreshTick, setCustomDateRange, activeAccountCurrency } = useGlobalFilters();
  const [cursor, setCursor] = React.useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [days, setDays] = React.useState<CalendarDaySummary[]>([]);
  const [loading, setLoading] = React.useState(true);

  const tz = filters.timezone ?? 'Asia/Ho_Chi_Minh';
  const shortTz = getShortTimezoneLabel(tz);
  const monthStr = formatMonthParam(cursor);

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await api.getCalendar({ ...filters, month: monthStr });
        if (!cancelled) setDays(res);
      } catch (err) {
        console.error('Failed to fetch calendar:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [filters, monthStr, refreshTick]);

  const handleDaySelect = (dateKey: string) => {
    setCustomDateRange({ from: dateKey, to: dateKey });
    router.push('/trades');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-fg">{t.calendar.title}</h1>
          <p className="mt-0.5 text-xs text-fg-muted">
            {t.calendar.subtitle} ({shortTz})
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="icon"
            variant="secondary"
            aria-label={t.calendar.prevMonth}
            onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() - 1, 1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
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
            size="icon"
            variant="secondary"
            aria-label={t.calendar.nextMonth}
            onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() + 1, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <PnlCalendarCard
        cursor={cursor}
        days={days}
        loading={loading}
        currency={activeAccountCurrency}
        onSelectDate={handleDaySelect}
      />
    </div>
  );
}
