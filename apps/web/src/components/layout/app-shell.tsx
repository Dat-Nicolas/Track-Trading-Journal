'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Swords,
  Upload,
  Wallet,
} from 'lucide-react';
import { BrandLogo } from '@/components/ui/brand-logo';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '@/lib/auth-context';
import { COMMUNITY_CONFIG } from '@/lib/community.config';
import { formatCurrency, pnlColorClass } from '@/lib/format';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';
import { FilterProvider, useGlobalFilters } from './filter-context';
import { GlobalTopbar } from './global-topbar';

function SidebarContent() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { t, locale, sidebarCollapsed, toggleSidebar } = usePreferences();
  const { selectedAccount, activeAccountCurrency, totalPortfolioEquity, totalPortfolioNetPnl } =
    useGlobalFilters();

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  const navGroups = React.useMemo(
    () => [
      {
        title: t.nav.groupOverview,
        items: [
          { href: '/', label: t.nav.dashboard, icon: LayoutDashboard },
          { href: '/calendar', label: t.nav.calendar, icon: CalendarDays },
        ],
      },
      {
        title: t.nav.groupJournal,
        items: [
          { href: '/trades', label: t.nav.trades, icon: BookOpen },
          { href: '/solo', label: t.nav.solo, icon: Swords },
        ],
      },
      {
        title: t.nav.groupData,
        items: [
          { href: '/import', label: t.nav.import, icon: Upload },
          { href: '/accounts', label: t.nav.accounts, icon: Wallet },
        ],
      },
    ],
    [t.nav],
  );

  const equityValue = selectedAccount ? selectedAccount.currentEquity : totalPortfolioEquity;
  const pnlValue = selectedAccount ? selectedAccount.netPnl : totalPortfolioNetPnl;

  return (
    <aside
      data-collapsed={sidebarCollapsed ? 'true' : 'false'}
      className={cn(
        'sticky top-0 z-40 hidden h-screen shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200 md:flex',
        sidebarCollapsed ? 'w-[68px]' : 'w-[240px]',
      )}
    >
      {/* Header: Always-visible toggle button in BOTH expanded and collapsed states */}
      <div
        className={cn(
          'flex h-14 items-center border-b border-border',
          sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}
      >
        {!sidebarCollapsed && (
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <BrandLogo className="h-8 w-8 rounded-lg" />
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold tracking-tight text-fg">
                Omni Calendar
              </p>
              <p className="truncate text-[11px] text-fg-muted">{t.nav.brandSubtitle}</p>
            </div>
          </Link>
        )}

        <button
          type="button"
          onClick={toggleSidebar}
          title={sidebarCollapsed ? t.nav.expandSidebar : t.nav.collapseSidebar}
          aria-label={sidebarCollapsed ? t.nav.expandSidebar : t.nav.collapseSidebar}
          data-testid="sidebar-toggle-btn"
          className={cn(
            'flex items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
            sidebarCollapsed
              ? 'h-9 w-9 border border-border bg-surface text-fg-secondary shadow-card hover:border-border-strong hover:text-fg'
              : 'h-8 w-8 text-fg-muted hover:bg-hover hover:text-fg',
          )}
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            {!sidebarCollapsed ? (
              <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint">
                {group.title}
              </p>
            ) : (
              <div className="mx-auto my-1 h-px w-6 bg-border" />
            )}

            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);

              const linkNode = (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'group relative flex items-center rounded-lg text-[13px] font-medium transition-all duration-150',
                    sidebarCollapsed ? 'h-9 justify-center px-0' : 'h-9 gap-2.5 px-2.5',
                    isActive
                      ? 'bg-[var(--accent-bg)] text-fg ring-1 ring-inset ring-[var(--accent-border)]'
                      : 'text-fg-muted hover:bg-hover hover:text-fg',
                  )}
                >
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0 transition-colors',
                      isActive ? 'text-[var(--accent-fg)]' : 'text-fg-muted group-hover:text-fg',
                    )}
                  />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );

              if (sidebarCollapsed) {
                return (
                  <Tooltip key={item.href}>
                    <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                    <TooltipContent side="right">{item.label}</TooltipContent>
                  </Tooltip>
                );
              }
              return linkNode;
            })}
          </div>
        ))}
      </nav>

      {/* Footer: 1-Click Telegram Community CTA + Account Equity Summary + User Identity */}
      <div className="space-y-2.5 border-t border-border p-3">
        {sidebarCollapsed ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <a
                  href={COMMUNITY_CONFIG.telegramCommunityUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t.community.sidebarTooltip}
                  data-testid="sidebar-community-link"
                  className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/35 bg-sky-500/10 text-sky-600 transition-colors hover:border-sky-500/55 hover:bg-sky-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50 dark:text-sky-400"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                </a>
              </TooltipTrigger>
              <TooltipContent side="right">{t.community.sidebarTooltip}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href="/accounts"
                  className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-secondary shadow-card transition-colors hover:border-border-strong hover:text-fg"
                >
                  <Wallet className="h-4 w-4 text-indigo-500" />
                </Link>
              </TooltipTrigger>
              <TooltipContent side="right">
                {selectedAccount ? selectedAccount.name : t.nav.portfolioEquity}:{' '}
                {formatCurrency(equityValue, activeAccountCurrency)}
              </TooltipContent>
            </Tooltip>

            {user ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    aria-label={locale === 'vi' ? 'Đăng xuất' : 'Sign out'}
                    className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-muted transition-colors hover:border-border-strong hover:text-loss"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">
                  {user.name} · {locale === 'vi' ? 'Đăng xuất' : 'Sign out'}
                </TooltipContent>
              </Tooltip>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Link
                    href="/login"
                    aria-label={locale === 'vi' ? 'Đăng nhập' : 'Sign in'}
                    className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-fg-muted transition-colors hover:border-border-strong hover:text-fg"
                  >
                    <LogIn className="h-4 w-4" />
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="right">
                  {locale === 'vi' ? 'Đăng nhập' : 'Sign in'}
                </TooltipContent>
              </Tooltip>
            )}
          </>
        ) : (
          <>
            <a
              href={COMMUNITY_CONFIG.telegramCommunityUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={t.community.sidebarTooltip}
              data-testid="sidebar-community-link"
              className="group flex h-9 w-full items-center gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 text-[12.5px] font-medium text-fg transition-colors hover:border-sky-500/55 hover:bg-sky-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-600 dark:text-sky-400">
                <Send className="h-3 w-3" aria-hidden="true" />
              </span>
              <span className="truncate">{t.community.sidebarBtn}</span>
              <ArrowUpRight
                className="ml-auto h-3.5 w-3.5 shrink-0 text-sky-600 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 dark:text-sky-400"
                aria-hidden="true"
              />
            </a>

            {user && (
              <div className="rounded-xl border border-border bg-surface p-3 shadow-card">
                <div className="flex items-center justify-between">
                  <span className="truncate text-[11px] font-medium text-fg-muted">
                    {selectedAccount ? selectedAccount.name : t.nav.portfolioEquity}
                  </span>
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                </div>
                <p className="font-num mt-1 text-[15px] font-semibold text-fg">
                  {formatCurrency(equityValue, activeAccountCurrency)}
                </p>
                <p className={cn('font-num mt-0.5 text-[11px]', pnlColorClass(pnlValue))}>
                  {formatCurrency(pnlValue, activeAccountCurrency, true)} Net PnL
                </p>
              </div>
            )}

            {user ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-2.5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-[11px] font-semibold uppercase text-[var(--accent-fg)]">
                    {user.name.slice(0, 1)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-fg">{user.name}</p>
                    <p className="truncate text-[10.5px] text-fg-muted">{user.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  title={locale === 'vi' ? 'Đăng xuất' : 'Sign out'}
                  aria-label={locale === 'vi' ? 'Đăng xuất' : 'Sign out'}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-hover hover:text-loss"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-fg transition-colors hover:border-border-strong hover:bg-hover"
              >
                <LogIn className="h-3.5 w-3.5 text-[var(--accent-fg)]" />
                {locale === 'vi' ? 'Đăng nhập / Đăng ký' : 'Sign in / Register'}
              </Link>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading } = useAuth();
  const { locale } = usePreferences();

  const isAuthPage = pathname === '/login' || pathname === '/register';
  const isTrackRecordPage = pathname.startsWith('/track-record/');
  const isPublicRoute =
    isAuthPage || isTrackRecordPage || pathname === '/solo' || pathname.startsWith('/solo/');

  React.useEffect(() => {
    if (!loading && !user && !isPublicRoute) {
      router.replace('/login');
    }
  }, [loading, user, isPublicRoute, router]);

  const mobileNavItems = React.useMemo(
    () => [
      { href: '/', label: locale === 'vi' ? 'Tổng quan' : 'Home', icon: LayoutDashboard },
      { href: '/calendar', label: locale === 'vi' ? 'Lịch' : 'Calendar', icon: CalendarDays },
      { href: '/trades', label: locale === 'vi' ? 'Nhật ký' : 'Trades', icon: BookOpen },
      { href: '/solo', label: 'Solo', icon: Swords },
      { href: '/import', label: locale === 'vi' ? 'Đồng bộ' : 'Sync', icon: Upload },
      { href: '/accounts', label: locale === 'vi' ? 'Tài khoản' : 'Accounts', icon: Wallet },
    ],
    [locale],
  );

  if (isAuthPage || isTrackRecordPage) {
    return <>{children}</>;
  }

  if (!isPublicRoute && (loading || !user)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-fg">
        <div className="flex items-center gap-2.5 text-sm text-fg-muted">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-fg)]" />
          <span>{locale === 'vi' ? 'Đang kiểm tra phiên đăng nhập...' : 'Checking session...'}</span>
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={150}>
      <FilterProvider>
        <div className="flex min-h-screen overflow-x-clip bg-canvas text-fg">
          <SidebarContent />

          <div className="flex min-w-0 flex-1 flex-col">
            {/* Sticky Global Topbar (Desktop 1-row / Mobile Header + Filter Strip) */}
            <GlobalTopbar />

            <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 pb-24 md:py-5 md:pb-6 lg:px-6 lg:py-6">
              {children}
            </main>
          </div>
        </div>

        {/* Fixed Mobile Bottom Navigation Bar (< md) */}
        <nav
          aria-label="Mobile Navigation"
          data-testid="mobile-bottom-nav"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-topbar/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          <div className="grid grid-cols-6">
            {mobileNavItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[54px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[10.5px] font-medium transition-colors',
                    isActive ? 'text-[var(--accent-fg)]' : 'text-fg-muted active:text-fg',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-7 w-10 items-center justify-center rounded-full transition-colors',
                      isActive && 'bg-[var(--accent-bg)]',
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <span className="truncate leading-none">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </FilterProvider>
    </TooltipProvider>
  );
}
