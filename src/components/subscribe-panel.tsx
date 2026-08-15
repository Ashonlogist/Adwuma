import { useState } from 'react'
import { toast } from 'sonner'
import { BadgeCheck, Heart, Loader2, Smartphone, CreditCard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ThemeToggle } from '@/components/theme-toggle'
import { useMonetization, TRIAL_DAYS } from '@/hooks/use-monetization'

const BENEFITS = [
  'AI relevance scoring on every job',
  'Auto-ingestion from Adzuna + RSS feeds',
  'Contact discovery for companies',
  'Personalized outreach drafts',
]

function formatDate(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/**
 * One panel for all money flows:
 * - donation mode  -> voluntary support pitch
 * - freemium       -> "unlock AI features" pitch (embedded card)
 * - paywall        -> full-screen gate
 */
export function SubscribePanel({ variant = 'card' }: { variant?: 'card' | 'paywall' | 'banner' }) {
  const { mode, isSupporting, trialActive, trialEndsAt, support } = useMonetization()
  const [busy, setBusy] = useState(false)

  const voluntary = mode === 'donation'
  const title = voluntary ? 'Support Adwuma Wura' : 'Adwuma Wura Premium'
  const subtitle = voluntary
    ? 'Adwuma Wura is free for job-seekers. If it helps, chip in GHS 5 — completely optional.'
    : 'Unlock everything with a one-time GHS 5 payment (30 days).'

  async function subscribe() {
    setBusy(true)
    try {
      await support()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start checkout')
    } finally {
      setBusy(false)
    }
  }

  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold leading-snug">{title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {isSupporting && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-600">
            <BadgeCheck className="size-3.5" /> Supporter
          </span>
        )}
      </div>

      {!isSupporting && (
        <>
          <ul className="mt-4 space-y-1.5 text-sm text-muted-foreground">
            {BENEFITS.map((b) => (
              <li key={b} className="flex items-center gap-2">
                <BadgeCheck className="size-4 shrink-0 text-primary" />
                {b}
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Smartphone className="size-3.5" /> MoMo
            </span>
            <span className="inline-flex items-center gap-1">
              <CreditCard className="size-3.5" /> Cards
            </span>
            <span className="rounded-full bg-background px-2 py-0.5 ring-1 ring-border">
              {voluntary ? 'voluntary' : `GHS 5 · 30 days`}
            </span>
            {!voluntary && trialActive && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary ring-1 ring-primary/20">
                Free trial ends {formatDate(trialEndsAt)}
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button className="w-full sm:w-auto" onClick={() => void subscribe()} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              <Heart className="size-4" />
              {voluntary ? 'Support Adwuma Wura — GHS 5' : trialActive ? 'Continue with Premium' : 'Pay once — GHS 5 · 30 days'}
            </Button>
            {!voluntary && <span className="w-full text-xs text-muted-foreground sm:w-auto">MoMo or card. No auto-renewal.</span>}
          </div>
        </>
      )}

      {isSupporting && (
        <p className="mt-3 text-sm text-muted-foreground">
          Thank you for keeping Adwuma Wura running. Your support directly funds the AI that finds and scores your
          jobs.
        </p>
      )}
    </>
  )

  if (variant === 'paywall') {
    return (
      <div className="relative flex min-h-screen items-center justify-center bg-background p-4">
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>
        <Card className="w-full max-w-md">
          <CardContent className="pt-6">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {TRIAL_DAYS}-day free trial · then GHS 5 (one-time)
            </p>
            {inner}
          </CardContent>
        </Card>
      </div>
    )
  }

  if (variant === 'banner') {
    return <div className="rounded-lg border bg-card p-3 shadow-sm">{inner}</div>
  }

  return (
    <Card>
      <CardContent className="pt-6">{inner}</CardContent>
    </Card>
  )
}
