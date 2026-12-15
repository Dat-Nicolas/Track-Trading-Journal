'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  Crown,
  Globe,
  Languages,
  LogOut,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { SegmentedControl } from '@/components/ui/segmented-control';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetCloseButton,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  DISPLAY_TIMEZONE_PRESETS,
  formatCompactCurrency,
  getShortTimezoneLabel,
} from '@/lib/format';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';
import { type DatePreset, useGlobalFilters } from './filter-context';

const ALL_ACCOUNTS_VAL = '__all__';

export function GlobalTopbar({ onOpenVip }: { onOpenVip?: () => void }) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const {
    theme,
    toggleTheme,
    locale,
    toggleLocale,
    t,
  } = usePreferences();

  const {
    accounts,
    filters,
    datePreset,
    isRefreshing,
    setFilters,
    applyDatePreset,
    setCustomDateRange,
    triggerGlobalRefresh,
    selectedAccount,
    activeAccountCurrency,
    totalPortfolioEquity,
  } = useGlobalFilters();

  const presetOptions = React.useMemo<
    Array<{ value: Exclude<DatePreset, 'custom'>; label: string }>
  >(
    () => [
      { value: '7d', label: '7D' },
      { value: '30d', label: '30D' },
      { value: '90d', label: '90D' },
      { value: 'ytd', label: 'YTD' },
      { value: 'all', label: t.common.all },
    ],
    [t.common.all],
  );

  const currentAccountVal = filters.accountId || ALL_ACCOUNTS_VAL;
  const activeTimezone = filters.timezone || 'Asia/Ho_Chi_Minh';
  const shortTz = getShortTimezoneLabel(activeTimezone);
  const hasActiveMobileFilter = Boolean(
    filters.from || filters.to || activeTimezone !== 'Asia/Ho_Chi_Minh',
  );

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-border bg-topbar backdrop-blur-md">
      {/* Row 1: Mobile Header (Logo + Account | Theme, VI/EN, Refresh) / Desktop Full Topbar */}
      <div className="flex h-14 items-center justify-between gap-2 px-3 md:gap-2.5 md:px-4 lg:px-6">
        {/* Left: Mobile Logo + Global Account Switcher */}
        <div className="flex min-w-0 flex-1 items-center gap-2 md:flex-none">
          <Link
            href="/"
            aria-label="TrackDailyTrade"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm md:hidden"
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
          </Link>

          <Select
            value={currentAccountVal}
            onValueChange={(val) =>
              setFilters((prev) => ({
                ...prev,
                accountId: val === ALL_ACCOUNTS_VAL ? '' : val,
              }))
            }
          >
            <SelectTrigger
              aria-label={t.topbar.selectAccount}
              className="h-9 min-w-0 flex-1 md:h-8 md:w-[235px] md:flex-none"
            >
              <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5 md:gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Wallet className="hidden h-3.5 w-3.5 shrink-0 text-[var(--accent-fg)] md:inline-block" />
                  <span className="truncate text-[12.5px] font-medium text-fg">
                    {selectedAccount
                      ? selectedAccount.name
                      : `${t.topbar.allAccounts} (${accounts.length})`}
                  </span>
                </span>
                <span className="font-num shrink-0 rounded bg-hover px-1.5 py-0.5 text-[11px] text-fg-secondary">
                  {formatCompactCurrency(
                    selectedAccount ? selectedAccount.currentEquity : totalPortfolioEquity,
                    activeAccountCurrency,
                  )}
                </span>
              </div>
            </SelectTrigger>
            <SelectContent className="w-[min(90vw,290px)]">
              <SelectItem value={ALL_ACCOUNTS_VAL}>
                <div className="flex w-full items-center justify-between gap-3">
                  <span className="font-medium">
                    {t.topbar.allAccounts} ({accounts.length})
                  </span>
                  <span className="font-num text-[11px] text-fg-muted">
                    {formatCompactCurrency(totalPortfolioEquity, activeAccountCurrency)}
                  </span>
                </div>
              </SelectItem>
              {accounts.length > 0 && <SelectSeparator />}
              {accounts.map((acc) => (
                <SelectItem key={acc.id} value={acc.id}>
                  <div className="flex w-full items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-fg">{acc.name}</p>
                      <p className="font-num text-[10.5px] text-fg-faint">#{acc.accountNumber}</p>
                    </div>
                    <span className="font-num shrink-0 text-[11.5px] text-fg-secondary">
                      {formatCompactCurrency(acc.currentEquity, acc.currency)}
                    </span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Right: Desktop Filters + Shared Independent Theme, Language & Refresh Controls */}
        <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
          <div className="hidden items-center gap-1.5 md:flex">
            <SegmentedControl
              options={presetOptions}
              value={datePreset === 'custom' ? ('all' as Exclude<DatePreset, 'custom'>) : datePreset}
              onChange={applyDatePreset}
              className={cn(
                datePreset === 'custom' &&
                  '[&_button]:bg-transparent [&_button]:text-fg-muted [&_button]:shadow-none [&_button]:ring-0',
              )}
            />

            <DateRangePicker
              from={filters.from ?? ''}
              to={filters.to ?? ''}
              onChange={setCustomDateRange}
            />

            <Select
              value={activeTimezone}
              onValueChange={(val) => setFilters((prev) => ({ ...prev, timezone: val }))}
            >
              <SelectTrigger aria-label={t.topbar.displayTimezone} className="h-8 w-[92px] shrink-0">
                <div className="flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                  <SelectValue>{shortTz}</SelectValue>
                </div>
              </SelectTrigger>
              <SelectContent className="w-[195px]" align="end">
                {DISPLAY_TIMEZONE_PRESETS.map((tz) => (
                  <SelectItem key={tz.value} value={tz.value}>
                    {tz.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="mx-0.5 h-4 w-px bg-border" />
          </div>

          {/* Mobile VIP & Community Trigger (< md only; Desktop trigger lives in Sidebar) */}
          {onOpenVip && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={onOpenVip}
              title={t.community.sidebarBtn}
              aria-label={t.community.sidebarBtn}
              data-testid="mobile-vip-btn"
              className="h-9 min-w-[36px] gap-1 border-amber-500/35 bg-amber-500/10 px-2 text-fg hover:bg-amber-500/20 md:hidden"
            >
              <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              <span className="text-[11px] font-semibold leading-none">
                {t.community.mobileBtn}
              </span>
            </Button>
          )}

          {/* Independent Button 1: Theme Toggle (Dark <-> Light) */}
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

          {/* Independent Button 2: Language Toggle (VI <-> EN) */}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={toggleLocale}
            title={locale === 'vi' ? t.topbar.switchToEn : t.topbar.switchToVi}
            aria-label={locale === 'vi' ? t.topbar.switchToEn : t.topbar.switchToVi}
            data-testid="locale-toggle-btn"
            className="h-9 gap-1 px-2.5 md:h-8"
          >
            <Languages className="h-3.5 w-3.5 text-fg-muted" />
            <span className="font-num text-[11.5px] font-semibold uppercase text-fg">
              {locale}
            </span>
          </Button>

          {/* Refresh */}
          <Button
            type="button"
            size="icon"
            variant="secondary"
            title={t.topbar.refresh}
            aria-label={t.topbar.refresh}
            onClick={() => void triggerGlobalRefresh()}
            className="h-9 w-9 md:h-8 md:w-8"
          >
            <RefreshCw
              className={cn(
                'h-3.5 w-3.5 text-fg-secondary',
                isRefreshing && 'animate-spin text-[var(--accent-fg)]',
              )}
            />
          </Button>

          {/* Mobile Sign Out (< md only; desktop has it in Sidebar footer) */}
          {user && (
            <Button
              type="button"
              size="icon"
              variant="secondary"
              title={locale === 'vi' ? 'Đăng xuất' : 'Sign out'}
              aria-label={locale === 'vi' ? 'Đăng xuất' : 'Sign out'}
              onClick={async () => {
                await logout();
                router.replace('/login');
              }}
              className="h-9 w-9 md:hidden"
            >
              <LogOut className="h-3.5 w-3.5 text-fg-secondary" />
            </Button>
          )}
        </div>
      </div>

      {/* Row 2 (< md only): Smooth-scrolling Date Presets + Filter Sheet (DateRangePicker + Timezone) */}
      <div className="flex items-center gap-2 border-t border-border px-3 py-2 md:hidden">
        <div className="min-w-0 flex-1 overflow-x-auto no-scrollbar">
          <SegmentedControl
            options={presetOptions}
            value={datePreset === 'custom' ? ('all' as Exclude<DatePreset, 'custom'>) : datePreset}
            onChange={applyDatePreset}
            className={cn(
              'w-max',
              datePreset === 'custom' &&
                '[&_button]:bg-transparent [&_button]:text-fg-muted [&_button]:shadow-none [&_button]:ring-0',
            )}
          />
        </div>

        <Sheet>
          <SheetTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="relative h-9 shrink-0 gap-1.5 px-2.5 text-xs"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-fg-muted" />
              <span>{locale === 'vi' ? 'Bộ lọc' : 'Filter'}</span>
              {hasActiveMobileFilter && (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" aria-hidden="true" />
              )}
            </Button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader className="px-4 py-3.5">
              <SheetTitle>{locale === 'vi' ? 'Bộ lọc' : 'Filters'}</SheetTitle>
              <SheetCloseButton />
            </SheetHeader>
            <div className="space-y-4 px-4 py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-fg-muted">{t.topbar.customDate}</label>
                <DateRangePicker
                  from={filters.from ?? ''}
                  to={filters.to ?? ''}
                  onChange={setCustomDateRange}
                  className="h-10 w-full justify-between"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-fg-muted">
                  {t.topbar.displayTimezone}
                </label>
                <Select
                  value={activeTimezone}
                  onValueChange={(val) => setFilters((prev) => ({ ...prev, timezone: val }))}
                >
                  <SelectTrigger aria-label={t.topbar.displayTimezone} className="h-10 w-full">
                    <div className="flex items-center gap-2">
                      <Globe className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                      <SelectValue />
                    </div>
                  </SelectTrigger>
                  <SelectContent className="w-[var(--radix-select-trigger-width)]">
                    {DISPLAY_TIMEZONE_PRESETS.map((tz) => (
                      <SelectItem key={tz.value} value={tz.value}>
                        {tz.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
