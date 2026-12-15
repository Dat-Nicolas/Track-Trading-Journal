'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Activity,
  Bot,
  Check,
  Copy,
  Crown,
  Download,
  ExternalLink,
  QrCode,
  Send,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { COMMUNITY_CONFIG, getTelegramAdminUrl } from '@/lib/community.config';
import { usePreferences } from '@/lib/preferences-context';

interface CommunityVipDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below when clipboard API permission is unavailable
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function CommunityVipDialog({ open, onOpenChange }: CommunityVipDialogProps) {
  const { t } = usePreferences();
  const c = t.community;

  const [copiedField, setCopiedField] = React.useState<'url' | 'code' | null>(null);
  const [qrError, setQrError] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async (field: 'url' | 'code', value: string) => {
    const ok = await copyText(value);
    if (!ok) return;
    setCopiedField(field);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopiedField(null), 2000);
  };

  const proofUrl = getTelegramAdminUrl(
    c.proofMessage.replace('{code}', COMMUNITY_CONFIG.referralCode),
  );
  const botUrl = getTelegramAdminUrl(c.botMessage);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="community-vip-dialog"
        className="max-w-xl space-y-4 overflow-x-hidden"
      >
        {/* Header */}
        <div className="pr-8">
          <Badge variant="default" className="mb-2">
            <Crown className="h-3 w-3" aria-hidden="true" />
            {c.dialogBadge}
          </Badge>
          <DialogTitle>{c.dialogTitle}</DialogTitle>
          <DialogDescription>{c.dialogDesc}</DialogDescription>
        </div>

        {/* Step 1-2: Free Telegram Community */}
        <section className="rounded-xl border border-border bg-elevated/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Users className="h-4 w-4 shrink-0 text-[var(--accent-fg)]" aria-hidden="true" />
              <h3 className="text-[13px] font-semibold text-fg">{c.step12Title}</h3>
            </div>
            <Badge variant="secondary">{c.step12Label}</Badge>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">{c.step12Desc}</p>
          <a
            href={COMMUNITY_CONFIG.telegramCommunityUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-fg"
          >
            <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {c.step12Cta}
            <ExternalLink className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
          </a>
        </section>

        {/* Step 3A: Free VIP Signals via GTC Referral */}
        <section className="space-y-3 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-bg)]/35 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Crown className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
              <h3 className="text-[13px] font-semibold text-fg">{c.step3ATitle}</h3>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant="secondary">{c.step3ALabel}</Badge>
              <Badge variant="profit">{c.step3ABadge}</Badge>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-fg-muted">{c.step3ADesc}</p>

          {/* Referral Link */}
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-fg-muted">{c.refLinkLabel}</span>
            <div className="flex min-w-0 items-center gap-2">
              <code
                data-testid="vip-ref-url"
                className="font-num min-w-0 flex-1 truncate rounded-lg border border-border bg-surface px-3 py-2 text-xs text-fg"
              >
                {COMMUNITY_CONFIG.referralUrl}
              </code>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                data-testid="copy-ref-url-btn"
                className="shrink-0"
                onClick={() => void handleCopy('url', COMMUNITY_CONFIG.referralUrl)}
              >
                {copiedField === 'url' ? (
                  <Check className="h-3.5 w-3.5 text-profit" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedField === 'url' ? t.common.copied : t.common.copy}
              </Button>
            </div>
          </div>

          {/* Referral Code */}
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-fg-muted">{c.refCodeLabel}</span>
            <div className="flex min-w-0 items-center gap-2">
              <code
                data-testid="vip-ref-code"
                className="font-num min-w-0 flex-1 truncate rounded-lg border border-border bg-surface px-3 py-2 text-sm font-semibold tracking-wider text-fg"
              >
                {COMMUNITY_CONFIG.referralCode}
              </code>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                data-testid="copy-ref-code-btn"
                className="shrink-0"
                onClick={() => void handleCopy('code', COMMUNITY_CONFIG.referralCode)}
              >
                {copiedField === 'code' ? (
                  <Check className="h-3.5 w-3.5 text-profit" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedField === 'code' ? t.common.copied : t.common.copy}
              </Button>
            </div>
          </div>

          {/* QR Code + Download */}
          <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface p-3 sm:flex-row">
            {!qrError ? (
              <div className="shrink-0 rounded-lg border border-border bg-white p-2 shadow-card">
                <img
                  src={COMMUNITY_CONFIG.qrImagePath}
                  alt={c.qrAlt}
                  width={116}
                  height={116}
                  data-testid="vip-qr-img"
                  onError={() => setQrError(true)}
                  className="h-[116px] w-[116px] object-contain [image-rendering:pixelated]"
                />
              </div>
            ) : (
              <div className="flex h-[116px] w-[116px] shrink-0 flex-col items-center justify-center rounded-lg border border-dashed border-border-strong bg-elevated p-2 text-center text-[11px] text-fg-muted">
                <QrCode className="mb-1 h-6 w-6" aria-hidden="true" />
                <span className="leading-tight">
                  {c.qrFallback} <strong className="font-num text-fg">{COMMUNITY_CONFIG.referralCode}</strong>
                </span>
              </div>
            )}

            <div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center sm:items-start sm:text-left">
              <p className="text-xs leading-relaxed text-fg-muted">{c.qrHint}</p>
              <a
                href={COMMUNITY_CONFIG.qrImagePath}
                download={`GTC-Referral-${COMMUNITY_CONFIG.referralCode}.png`}
                data-testid="download-qr-link"
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-elevated px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-fg"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {c.saveQrBtn}
              </a>
            </div>
          </div>

          {/* Primary CTA: Send Proof to Admin */}
          <a
            href={proofUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="send-proof-cta"
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3.5 text-[13px] font-medium text-primary-foreground shadow-card transition-opacity hover:opacity-90"
          >
            <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{c.sendProofCta}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
          </a>
        </section>

        {/* Step 3B: Paid VIP + Automated Bot */}
        <section className="rounded-xl border border-border bg-elevated/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Bot className="h-4 w-4 shrink-0 text-[var(--accent-fg)]" aria-hidden="true" />
              <h3 className="text-[13px] font-semibold text-fg">{c.step3BTitle}</h3>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant="secondary">{c.step3BLabel}</Badge>
              <Badge variant="outline">{c.step3BBadge}</Badge>
            </div>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">{c.step3BDesc}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link
              href={COMMUNITY_CONFIG.paperTrackRecordPath}
              onClick={() => onOpenChange(false)}
              data-testid="vip-live-track-record-link"
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[var(--accent-border)] bg-[var(--accent-bg)] px-3 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90"
            >
              <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {c.liveTrackRecordCta}
            </Link>
            <a
              href={botUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-fg"
            >
              <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {c.contactBotCta}
              <ExternalLink className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
            </a>
          </div>
        </section>

        {/* Footer (Step 3C): TikTok */}
        <div className="flex items-center justify-end border-t border-border pt-3">
          <a
            href={COMMUNITY_CONFIG.tiktokUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-hover hover:text-fg"
          >
            {c.tiktokCta}
            <ExternalLink className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
