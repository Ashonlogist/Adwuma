import { ExternalLink } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card, CardContent } from '@/components/ui/card'
import type { Ad } from '@/lib/types'

/**
 * A clearly-labeled ad slot. Never styled like a job, contact or
 * recommendation — the "Sponsored" badge is always visible and links open in
 * a new tab with rel="sponsored" so nothing misleads the user or search engines.
 */
export function SponsoredAd({ ad, variant = 'card', className }: { ad: Ad; variant?: 'card' | 'banner'; className?: string }) {
  if (variant === 'banner') {
    return (
      <a
        href={ad.cta_url}
        target="_blank"
        rel="sponsored noopener noreferrer"
        className={cn(
          'group block rounded-lg border border-dashed bg-muted/40 p-3 transition-colors hover:bg-muted/70',
          className,
        )}
      >
        <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          <span className="rounded-sm bg-background px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground ring-1 ring-border">
            Sponsored
          </span>
          <span>{ad.title}</span>
        </div>
        {ad.body && <p className="mt-1.5 text-xs leading-snug text-muted-foreground">{ad.body}</p>}
        <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary group-hover:underline">
          {ad.cta_label}
          <ExternalLink className="size-3" />
        </span>
      </a>
    )
  }

  return (
    <Card className={cn('border-dashed', className)}>
      <CardContent className="pt-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground ring-1 ring-border">
              Sponsored
            </span>
            <h3 className="mt-2 font-medium leading-snug">{ad.title}</h3>
          </div>
        </div>
        {ad.body && <p className="mt-1.5 text-sm leading-snug text-muted-foreground">{ad.body}</p>}
        <a
          href={ad.cta_url}
          target="_blank"
          rel="sponsored noopener noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          {ad.cta_label}
          <ExternalLink className="size-3.5" />
        </a>
      </CardContent>
    </Card>
  )
}
