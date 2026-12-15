'use client';

import { API_BASE_URL } from '@/lib/api';

export function GoogleAuthButton({ label = 'Tiếp tục với Google' }: { label?: string }) {
  return (
    <div className="space-y-4">
      <a
        href={`${API_BASE_URL}/auth/google`}
        className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.99]"
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.01c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.11A11.99 11.99 0 0 0 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.28 14.28A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.29A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.11z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.69 1.29 6.61l3.99 3.11C6.23 6.86 8.88 4.75 12 4.75z"
          />
        </svg>
        {label}
      </a>

      <div className="relative flex items-center py-0.5">
        <div className="flex-1 border-t border-slate-200" />
        <span className="px-3 text-[11.5px] font-medium text-slate-400">
          hoặc tiếp tục với email
        </span>
        <div className="flex-1 border-t border-slate-200" />
      </div>
    </div>
  );
}
