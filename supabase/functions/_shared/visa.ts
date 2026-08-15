// Visa-sponsorship classification shared by the scoring pipeline and the
// client feed. Two layers:
//   1. A deterministic phrase scan over the FULL ad text (cheap, precise).
//   2. The AI prompt in ranking.ts injects the found signal as a hint so the
//      model confirms/refines it instead of lazily returning "unknown".
//
// Order matters: strong negative phrases are checked BEFORE positives so an
// ad like "No visa sponsorship is provided" never reads as a "yes".

export type VisaStatus = 'yes' | 'no' | 'unknown'

/** Negative signals — the ad demands existing right-to-work or declines to sponsor. */
const VISA_NO: RegExp[] = [
  /\bno\s+visa\s+(sponsor|sponsorship|sponsoring)\b/,
  /\bno\s+sponsorship\b/,
  /\b(?:unable|cannot|can'?t|will\s+not|won'?t|do(?:es)?\s+not|don'?t|doesn'?t|are\s+not|is\s+not|we\s+are\s+not\s+able)\s+(?:to\s+)?(?:provide|offer|support|arrange|cover|sponsor)\s+(?:visa\s+|any\s+)?(?:sponsorship|sponsoring|sponsor|visa|relocation)\b/,
  /\bsponsorship\s+(?:is\s+)?(?:not|unavailable)\b/,
  /\bsponsorship\s+not\s+(?:available|provided|offered)\b/,
  /\bno\s+relocation\b/,
  /\brelocation\s+(?:is\s+)?(?:not\s+|no\s+)?(?:provided|available|offered)\b/,
  /\b(?:must|required|require|requires|need|needs|evidence|already|existing|hold|holds|have|has|authori[sz]ed|eligible|be\s+eligible)\b[^.]{0,60}\bright\s+to\s+work\b/,
  /\b(?:must|required|require|need|holds?|have|already)\b[^.]{0,60}\bwork\s+(?:authori[sz]ation|permit|visa)\b/,
  /\b(?:uk|eu|gb|british|irish|eu\/eea|eea|australian|australia)\s+(?:passport|citizenship|citizen|nationals?)\s*(?:required|only)?\b/,
  /\b(?:citizens?\s+(?:only|required)|citizenship\s+required|nationals?\s+only|passport\s+required)\b/,
  /\bnot\s+open\s+to\s+(?:international|candidates\s+from\s+abroad|overseas)\b/,
]

/** Positive signals — the employer offers/arranges a visa or relocation. */
const VISA_YES: RegExp[] = [
  /\bvisa\s+(?:sponsorship|sponsoring|sponsored|sponsor)\b/,
  /\bsponsor(?:s|ing|ed)?\s+(?:the\s+|your\s+)?(?:work\s+)?visa\b/,
  /\b(?:we|company)\s+(?:can|will|are\s+able|are\s+happy|are\s+keen)\s+to\s+sponsor\b/,
  /\b(?:able|happy|willing|available|offered|provided|possible)\s+to\s+sponsor\b/,
  /\bsponsorship\s+(?:available|offered|provided|can\s+be\s+arranged|for\s+the\s+right\s+candidate|package)\b/,
  /\b(?:visa|immigration)\s+(?:support|assistance|services|processing|application|arrangements|fees\s+covered|costs?)\b/,
  /\bwork\s+visa\b/,
  /\b(?:tier\s+2|tier\s+5|skilled\s+worker|health\s+and\s+care\s+worker|certificate\s+of\s+sponsorship|global\s+talent|skilled\s+worker\s+route)\b/,
  /\brelocation\s*:?\s*(?:package|assistance|support|allowance|bonus|can\s+be\s+provided|offered|available|provided)\b/,
  /\b(?:offer|offers|provided|available|cover|covering|full|generous|advanced)\s+relocation\s*(?:package|assistance|support)?\b/,
  /\brelocation\s+(?:for|of|to)\b[^.]{0,60}\b(?:candidate|relocat|you)\b/,
  /\b(?:welcome|welcome\s+applications?|open)\s+(?:from\s+|to\s+)?(?:international|candidates\s+from\s+abroad|overseas|applicants\s+from\s+abroad)\b/,
  /\bcandidates\s+(?:from|based)\s+(?:abroad|overseas)\b/,
  /\b(?:visa|relocation)\s+assistance\s+available\b/,
]

/** Normalize for matching: lowercase, collapse whitespace, keep punctuation. */
export function normalizeVisaText(description?: string | null): string {
  return (description ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export function visaSignal(text: string): { status: VisaStatus; phrase: string | null } {
  for (const re of VISA_NO) {
    const m = text.match(re)
    if (m) return { status: 'no', phrase: m[0].slice(0, 80) }
  }
  for (const re of VISA_YES) {
    const m = text.match(re)
    if (m) return { status: 'yes', phrase: m[0].slice(0, 80) }
  }
  return { status: 'unknown', phrase: null }
}

export function classifyVisa(description?: string | null): VisaStatus {
  return visaSignal(normalizeVisaText(description)).status
}

/** Short human hint for prompt injection, or null when the ad is silent. */
export function visaHint(description?: string | null): string | null {
  const { status, phrase } = visaSignal(normalizeVisaText(description))
  return status === 'unknown' ? null : `${status} — found "${phrase}"`
}
