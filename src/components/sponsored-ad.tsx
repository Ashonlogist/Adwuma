import { ExternalLink } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card, CardContent } from '@/components/ui/card'
import type { Ad } from '@/lib/types'

/**
 * A clearly-labeled ad slot. Never styled like a job, contact or
 * recommendation — the "Sponsored" badge is always visible and links open in
 * a new tab with rel="sponsored" so nothing misleads the user or search engines.
 */
function AdMedia({ ad }: { ad: Ad }) {
  if (ad.video_url) {
    return (
      <video
        src={ad.video_url}
        className="pointer-events-none h-full w-full object-cover"
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        aria-label={ad.title}
      />
    )
  }
  if (ad.image_url) {
    return <img src={ad.image_url} alt={ad.title} loading="lazy" className="h-full w-full object-cover" />
  }
  return null
}

export function SponsoredAd({ ad, variant = 'card', className }: { ad: Ad; variant?: 'card' | 'banner'; className?: string }) {
  if (variant === 'banner') {
    return (
      <a
        href={ad.cta_url}
        target="_blank"
        rel="sponsored noopener noreferrer"
        className={cn(
          'group block overflow-hidden rounded-lg border border-dashed bg-muted/40 transition-colors hover:bg-muted/70',
          className,
        )}
      >
        {(ad.image_url || ad.video_url) && (
          <div className="relative aspect-video w-full overflow-hidden bg-muted">
            <AdMedia ad={ad} />
            <span className="absolute left-2 top-2 rounded-sm bg-background/90 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground ring-1 ring-border">
              Sponsored
            </span>
          </div>
        )}
        <div className="p-3">
          {!(ad.image_url || ad.video_url) && (
            <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              <span className="rounded-sm bg-background px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground ring-1 ring-border">
                Sponsored
              </span>
              <span>{ad.title}</span>
            </div>
          )}
          {(ad.image_url || ad.video_url) && (
            <p className="text-sm font-medium leading-snug">{ad.title}</p>
          )}
          {ad.body && <p className="mt-1.5 text-xs leading-snug text-muted-foreground">{ad.body}</p>}
          <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary group-hover:underline">
            {ad.cta_label}
            <ExternalLink className="size-3" />
          </span>
        </div>
      </a>
    )
  }

  return (
    <Card className={cn('border-dashed', className)}>
      {(ad.image_url || ad.video_url) && (
        <div className="relative aspect-[2/1] w-full overflow-hidden rounded-t-lg bg-muted">
          <AdMedia ad={ad} />
          <span className="absolute left-2 top-2 rounded-sm bg-background/90 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground ring-1 ring-border">
            Sponsored
          </span>
        </div>
      )}
      <CardContent className={cn('pt-6', (ad.image_url || ad.video_url) && 'pt-4')}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {!(ad.image_url || ad.video_url) && (
              <span className="inline-flex rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground ring-1 ring-border">
                Sponsored
              </span>
            )}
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
