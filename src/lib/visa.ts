// Visa-sponsorship detection from job ad text. For Ghana-based job seekers a
// role that sponsors the work visa is make-or-break (without it, getting there
// and staying is ruinously expensive), so the feed surfaces these prominently.

export type VisaStatus = 'yes' | 'no' | 'unknown'

const VISA_YES =
  /\bvisa\s*(sponsor|sponsored|sponsorship|sponsoring|support|supported|assistance|assist|provided|available|offered|arranged|covered)\b|\bsponsorship\b|\bsponsor(?:s|ed|ing)?\s+(?:the\s+)?(?:visa|relocation)\b|\bwork\s*visa\b|\bvisa\s*relocation\b|\brelocation\s*(package|assistance|support|available|provided)\b|\btier\s*2\b|\btier\s*5\b|\bskilled\s*worker\s*visa\b|\bhealth\s*and\s*care\s*worker\b|\bcertificate\s*of\s*sponsorship\b/i

const VISA_NO =
  /\bno\s+(?:visa\s+|any\s+)?(?:sponsor(?:ship|ing|ed)?|relocation)\b|\b(?:sponsor(?:ship|ing|ed)?|visa)\s+(?:is\s+|will\s+be\s+)?(?:not|no)\b|\b(?:cannot|can'?t|unable\s+to|do(?:es)?\s+not|will\s+not|won'?t)\s+(?:provide|offer|support|arrange|cover|sponsor)\s+(?:visa\s+|any\s+)?(?:sponsorship|sponsor(?:ing|ed)?)\b|\b(?:must|need(?:s)?)\s+(?:already\s+|to\s+already\s+)?(?:have|hold)\s+(?:a\s+)?(?:valid\s+)?(?:right\s+to\s+work|work\s+(?:authori[sz]ation|permit|visa))\b|\balready\s+(?:have|hold)\s+(?:a\s+)?(?:right\s+to\s+work|work\s+(?:authori[sz]ation|permit|visa))\b|\bexisting\s+right\s+to\s+work\b|\bno\s+relocation\b|\bwill\s+not\s+sponsor\b/i

export function detectVisa(description?: string | null): VisaStatus {
  if (!description) return 'unknown'
  const text = description.toLowerCase().replace(/\s+/g, ' ')
  if (VISA_NO.test(text)) return 'no'
  if (VISA_YES.test(text)) return 'yes'
  return 'unknown'
}
