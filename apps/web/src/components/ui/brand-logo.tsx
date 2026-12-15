import { cn } from '@/lib/utils';

export function BrandLogo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#09090B] text-white shadow-sm ring-1 ring-inset ring-white/10',
        className,
      )}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-[62%] w-[62%]" fill="none">
        <circle cx="12" cy="12" r="7.2" stroke="currentColor" strokeWidth="3.4" />
      </svg>
    </span>
  );
}
