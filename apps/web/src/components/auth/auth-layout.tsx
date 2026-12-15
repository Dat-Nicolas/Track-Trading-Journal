'use client';

import * as React from 'react';
import Link from 'next/link';
import { Activity, BarChart3, ShieldCheck, TrendingUp, Zap } from 'lucide-react';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}

const HIGHLIGHTS = [
  {
    icon: Zap,
    title: 'Đồng bộ dữ liệu Realtime',
    desc: 'Tự động ghi nhận lịch sử giao dịch qua Webhook Key cá nhân hóa.',
    tone: 'bg-indigo-50 text-indigo-600 ring-indigo-100',
  },
  {
    icon: BarChart3,
    title: 'Phân tích hiệu suất chuyên sâu',
    desc: 'Biểu đồ Equity, lịch PnL theo ngày, Winrate và Profit Factor chuẩn xác.',
    tone: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
  },
  {
    icon: ShieldCheck,
    title: 'Không gian dữ liệu độc lập',
    desc: 'Tài khoản giao dịch, nhật ký lệnh và chiến lược tách biệt hoàn toàn.',
    tone: 'bg-sky-50 text-sky-600 ring-sky-100',
  },
];

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-slate-50 via-white to-indigo-50/80 text-slate-900">
      {/* Subtle bright ambient gradients */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-32 -top-32 h-[440px] w-[440px] rounded-full bg-indigo-200/40 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-24 h-[460px] w-[460px] rounded-full bg-sky-200/45 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/3 h-[300px] w-[300px] -translate-x-1/2 rounded-full bg-violet-100/50 blur-3xl"
      />

      {/* Top minimal bar */}
      <header className="relative z-10 mx-auto flex h-16 max-w-6xl items-center px-5 sm:px-8">
        <Link href="/login" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-500/25">
            <Activity className="h-4 w-4" />
          </div>
          <span className="text-[15px] font-bold tracking-tight text-slate-900">
            TrackDailyTrade
          </span>
        </Link>
      </header>

      {/* Main 2-column content */}
      <main className="relative z-10 mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-10 px-5 pb-12 pt-4 sm:px-8 lg:grid-cols-12 lg:gap-12">
        {/* Left showcase panel */}
        <section className="hidden space-y-8 lg:col-span-6 lg:block">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200/80 bg-indigo-50/90 px-3 py-1 text-[11.5px] font-semibold text-indigo-700">
              <TrendingUp className="h-3.5 w-3.5" />
              Trading Journal &amp; Analytics
            </span>
            <h2 className="text-3xl font-bold leading-tight tracking-tight text-slate-900 xl:text-[34px]">
              Biến lịch sử giao dịch thành{' '}
              <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">
                lợi thế kỷ luật
              </span>
            </h2>
            <p className="max-w-lg text-sm leading-relaxed text-slate-600">
              Theo dõi hiệu suất từng chiến lược, kiểm soát rủi ro và tự động đồng bộ mọi lệnh
              MT5 về bảng điều khiển cá nhân theo thời gian thực.
            </p>
          </div>

          {/* Bright Fintech Mini Preview Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white/90 p-5 shadow-[0_18px_40px_-18px_rgba(15,23,42,0.12)] backdrop-blur-md">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Portfolio Equity Curve
                </p>
                <p className="font-num mt-0.5 text-2xl font-bold text-slate-900">$124,850.00</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200/70">
                +24.85%
              </span>
            </div>

            <svg
              viewBox="0 0 360 92"
              className="mt-4 h-20 w-full overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="authEquityFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#6366f1" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#6366f1" stopOpacity="0.0" />
                </linearGradient>
                <linearGradient id="authEquityStroke" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#6366f1" />
                  <stop offset="100%" stopColor="#10b981" />
                </linearGradient>
              </defs>
              <path
                d="M0 78 C 32 72, 48 64, 72 66 C 98 68, 114 48, 146 50 C 176 52, 194 34, 226 36 C 254 38, 276 20, 304 22 C 326 24, 342 12, 360 8 L 360 92 L 0 92 Z"
                fill="url(#authEquityFill)"
              />
              <path
                d="M0 78 C 32 72, 48 64, 72 66 C 98 68, 114 48, 146 50 C 176 52, 194 34, 226 36 C 254 38, 276 20, 304 22 C 326 24, 342 12, 360 8"
                fill="none"
                stroke="url(#authEquityStroke)"
                strokeWidth="2.75"
                strokeLinecap="round"
              />
              <circle cx="360" cy="8" r="4.5" fill="#10b981" stroke="#ffffff" strokeWidth="2" />
            </svg>

            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-3.5">
              <div>
                <p className="text-[11px] text-slate-400">Win Rate</p>
                <p className="font-num mt-0.5 text-sm font-semibold text-slate-800">64.2%</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Profit Factor</p>
                <p className="font-num mt-0.5 text-sm font-semibold text-emerald-600">2.38</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Max Drawdown</p>
                <p className="font-num mt-0.5 text-sm font-semibold text-slate-800">3.1%</p>
              </div>
            </div>
          </div>

          {/* 3 Feature rows */}
          <div className="space-y-3.5">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${item.tone}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-[13px] font-semibold text-slate-800">{item.title}</p>
                    <p className="text-xs leading-relaxed text-slate-500">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Form Card */}
        <section className="mx-auto w-full max-w-[440px] lg:col-span-6 lg:ml-auto lg:mr-0">
          <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-6 shadow-[0_24px_60px_-20px_rgba(79,70,229,0.16)] backdrop-blur-xl sm:p-8">
            <div className="mb-6">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
              <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">{subtitle}</p>
            </div>

            {children}

            <div className="mt-6 border-t border-slate-100 pt-5 text-center text-[13px] text-slate-500">
              {footer}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
