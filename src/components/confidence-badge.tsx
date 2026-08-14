import { Badge } from '@/components/ui/badge'
import { CONTACT_CONFIDENCE_META } from '@/lib/constants'
import { cn } from '@/lib/utils'
import type { ContactConfidence } from '@/lib/types'

export function ConfidenceBadge({ confidence }: { confidence: ContactConfidence }) {
  const meta = CONTACT_CONFIDENCE_META[confidence]
  return (
    <Badge variant="outline" className={cn('gap-1 font-normal', meta.className)}>
      <span
        className={cn(
          'size-1.5 rounded-full',
          confidence === 'verified' && 'bg-emerald-500',
          confidence === 'found' && 'bg-sky-500',
          confidence === 'inferred' && 'bg-amber-500',
        )}
      />
      {meta.label}
    </Badge>
  )
}
