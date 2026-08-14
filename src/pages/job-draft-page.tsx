import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  ArrowLeft,
  Building2,
  Check,
  Globe,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { FacebookIcon, InstagramIcon, LinkedinIcon } from '@/components/brand-icons'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfidenceBadge } from '@/components/confidence-badge'
import { SubscribePanel } from '@/components/subscribe-panel'
import { PageHeader } from '@/components/page-header'
import { useAppState } from '@/hooks/use-app-state'
import { useMonetization } from '@/hooks/use-monetization'
import * as db from '@/lib/db'
import * as ai from '@/lib/ai'
import { formatSalary } from '@/lib/format'
import type { Channel, Contact, ContactWithCompany, DraftedMessage, JobWithCompany } from '@/lib/types'

type Stage =
  | 'loading'
  | 'resolve-company'
  | 'discover-contacts'
  | 'draft'
  | 'reviewing'

export function JobDraftPage() {
  const { jobId } = useParams()
  const navigate = useNavigate()
  const { profile, refresh } = useAppState()
  const { mode, isPremium } = useMonetization()
  const premiumGated = mode === 'freemium' && !isPremium

  const [job, setJob] = useState<JobWithCompany | null>(null)
  const [companyStage, setCompanyStage] = useState<'pending' | 'resolving' | 'done' | 'error'>('pending')
  const [discoveryStage, setDiscoveryStage] = useState<'idle' | 'running' | 'done'>('idle')
  const [contacts, setContacts] = useState<ContactWithCompany[]>([])
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [drafts, setDrafts] = useState<DraftedMessage[]>([])
  const [saving, setSaving] = useState(false)
  const [stage, setStage] = useState<Stage>('loading')
  const [websiteInput, setWebsiteInput] = useState('')

  useEffect(() => {
    if (!jobId) return
    void (async () => {
      try {
        const j = await db.getJob(jobId)
        setJob(j)
        if (!j) {
          toast.error('Job not found')
          navigate('/jobs')
          return
        }
        if (j.company_id) {
          const existing = await db.listContacts(j.company_id)
          setContacts(
            existing.map((c) => ({
              ...c,
              company: null,
            })) as ContactWithCompany[],
          )
          if (existing.length) {
            setSelectedContactId(existing[0].id)
            setDiscoveryStage('done')
            setStage('draft')
          } else {
            setStage('discover-contacts')
          }
          setCompanyStage('done')
        } else {
          setStage('resolve-company')
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load job')
        navigate('/jobs')
      }
    })()
  }, [jobId, navigate])

  async function resolveCompany() {
    if (!job) return
    setCompanyStage('resolving')
    try {
      const company = await db.ensureCompany({
        name: job.company_name,
        country: job.country,
      })
      if (!company.website) {
        const resolved = await ai.resolveCompany(company.name, company.country)
        await db.updateCompany(company.id, {
          website: resolved.website ?? null,
          country: resolved.country ?? null,
          notes: resolved.notes ?? null,
        })
      }
      await db.updateJob(job.id, { company_id: company.id })
      const refreshed = await db.getJob(job.id)
      setJob(refreshed)
      setCompanyStage('done')
      setStage('discover-contacts')
      if (refreshed?.company?.website) {
        toast.success('Company resolved — official website found.')
      } else {
        toast.info('No website found automatically — add one below to continue.')
      }
    } catch (err) {
      setCompanyStage('error')
      toast.error(err instanceof Error ? err.message : 'Could not resolve company')
    }
  }

  async function saveWebsite() {
    if (!job?.company || !websiteInput.trim()) return
    const raw = websiteInput.trim()
    const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    try {
      await db.updateCompany(job.company.id, { website: url })
      const refreshed = await db.getJob(job.id)
      setJob(refreshed)
      setWebsiteInput('')
      toast.success('Website saved.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save website')
    }
  }

  async function discover() {
    if (!job?.company_id) return
    setDiscoveryStage('running')
    try {
      const company = await db.getCompany(job.company_id)
      if (!company) throw new Error('Company not found')
      if (!company.website) {
        setDiscoveryStage('idle')
        toast.error('This company has no website yet — add one in Step 1 first.')
        return
      }
      const found = await ai.discoverContacts(company)
      const saved: Contact[] = []
      for (const c of found) {
        saved.push(
          await db.upsertContact({
            company_id: company.id,
            email: c.email ?? null,
            whatsapp_number: c.whatsapp_number ?? null,
            linkedin_url: c.linkedin_url ?? null,
            facebook_url: c.facebook_url ?? null,
            instagram_url: c.instagram_url ?? null,
            name: c.name ?? null,
            role_title: c.role_title ?? null,
            confidence: c.confidence,
            source_url: c.source_url ?? null,
            notes: c.notes ?? null,
          }),
        )
      }
      if (saved.length === 0) {
        saved.push(
          await db.upsertContact({
            company_id: company.id,
            email: null,
            whatsapp_number: null,
            name: company.name,
            role_title: 'General contact',
            confidence: 'found',
            source_url: null,
            notes: 'No email or number was found on the website — type a recipient in the Review & Send queue.',
          }),
        )
      }
      const withCompany: ContactWithCompany[] = saved.map((c) => ({ ...c, company }))
      setContacts(withCompany)
      setSelectedContactId(withCompany[0]?.id ?? null)
      setDiscoveryStage('done')
      setStage('draft')
      toast.success(`Found ${saved.length} contact channel(s).`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Contact discovery failed')
      setDiscoveryStage('idle')
    }
  }

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedContactId) ?? null,
    [contacts, selectedContactId],
  )

  const canDraft = Boolean(selectedContact) && channels.length > 0

  function toggleChannel(channel: Channel) {
    setChannels((c) => (c.includes(channel) ? c.filter((x) => x !== channel) : [...c, channel]))
  }

  async function generateDrafts() {
    if (!profile || !job || !selectedContact) return
    try {
      const msgs = await ai.draftMessages(profile, job, selectedContact, { channels })
      setDrafts(msgs)
      setStage('reviewing')
      toast.success('Drafts ready — review before saving to the queue.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Draft generation failed')
    }
  }

  async function saveToQueue() {
    if (!job) return
    setSaving(true)
    try {
      for (const d of drafts) {
        await db.createApplication({
          job_id: job.id,
          contact_id: selectedContact?.id ?? null,
          company_id: job.company_id,
          channel: d.channel,
          draft_subject: d.subject,
          draft_body: d.body,
        })
      }
      await refresh()
      toast.success('Saved to the Review & Send queue.')
      navigate('/queue')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save drafts')
    } finally {
      setSaving(false)
    }
  }

  if (stage === 'loading') {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  if (premiumGated) {
    return (
      <div className="mx-auto max-w-md">
        <SubscribePanel variant="card" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <Button variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground" onClick={() => navigate('/jobs')}>
          <ArrowLeft className="size-4" /> Back to job feed
        </Button>
        <PageHeader
          title="Match a contact & draft outreach"
          description="Step by step: confirm the company, find a real contact, and draft a human, specific message."
        />
      </div>

      {job && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">{job.title}</CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="flex items-center gap-1">
                <Building2 className="size-3.5" /> {job.company_name}
              </span>
              {job.location && <span>{job.location}{job.country ? `, ${job.country}` : ''}</span>}
              <span>{formatSalary(job.salary_min, job.salary_max, job.salary_currency)}</span>
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {/* Step 1: company resolution */}
      <StepCard
        step={1}
        title="Confirm the company"
        done={companyStage === 'done'}
        doneLabel="Company resolved"
      >
        {companyStage === 'pending' && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              No company record yet — Adwuma Wura will create one and search for the official website so contact
              discovery has a real target.
            </p>
            <Button className="w-full sm:w-auto" onClick={resolveCompany}>
              <Globe className="size-4" /> Resolve company
            </Button>
          </div>
        )}
        {companyStage === 'resolving' && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Searching for the official website…
          </div>
        )}
        {companyStage === 'done' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge variant="outline" className="gap-1 border-emerald-500/30 bg-emerald-500/15 text-emerald-600">
                <Check className="size-3" /> {job?.company_name}
              </Badge>
              {job?.company?.website && (
                <a href={job.company.website} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">
                  {job.company.website}
                </a>
              )}
              {job?.company?.country && <span className="text-muted-foreground">{job.company.country}</span>}
            </div>
            {!job?.company?.website && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  value={websiteInput}
                  onChange={(e) => setWebsiteInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void saveWebsite()}
                  placeholder="e.g. https://example.com"
                />
                <Button className="w-full sm:w-auto" onClick={saveWebsite} disabled={!websiteInput.trim()}>
                  <Globe className="size-4" /> Save website & continue
                </Button>
              </div>
            )}
          </div>
        )}
        {companyStage === 'error' && (
          <p className="text-sm text-rose-600">Resolution failed — try again.</p>
        )}
      </StepCard>

      {/* Step 2: contact discovery */}
      <StepCard
        step={2}
        title="Find a real contact"
        done={discoveryStage === 'done'}
        doneLabel={contacts.length ? `${contacts.length} channel(s) found` : 'Contact found'}
      >
        {discoveryStage === 'idle' && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Fetch the company's careers/contact page (politely) and extract email, WhatsApp, SMS, phone and
              LinkedIn/Facebook/Instagram channels. Inferred addresses are always flagged as unverified.
            </p>
            <Button className="w-full sm:w-auto" onClick={discover}>
              <RefreshCw className="size-4" /> Discover contacts
            </Button>
          </div>
        )}
        {discoveryStage === 'running' && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Fetching {job?.company?.website ?? 'company site'}…
          </div>
        )}
        {discoveryStage === 'done' && contacts.length > 0 && (
          <RadioGroup value={selectedContactId ?? ''} onValueChange={setSelectedContactId}>
            <div className="space-y-2">
              {contacts.map((c) => (
                <label
                  key={c.id}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary"
                >
                  <RadioGroupItem value={c.id} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {c.name ?? c.company?.name ?? 'Contact'}
                      </span>
                      {c.role_title && <span className="text-sm text-muted-foreground">{c.role_title}</span>}
                      <ConfidenceBadge confidence={c.confidence} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-sm">
                      {c.email && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Mail className="size-3.5" /> {c.email}
                        </span>
                      )}
                      {c.whatsapp_number && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <MessageCircle className="size-3.5" /> {c.whatsapp_number}
                        </span>
                      )}
                      {c.linkedin_url && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <LinkedinIcon className="size-3.5" /> LinkedIn
                        </span>
                      )}
                      {c.facebook_url && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <FacebookIcon className="size-3.5" /> Facebook
                        </span>
                      )}
                      {c.instagram_url && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <InstagramIcon className="size-3.5" /> Instagram
                        </span>
                      )}
                      {c.confidence === 'inferred' && (
                        <span className="text-xs text-amber-600">Email pattern was guessed — not confirmed.</span>
                      )}
                    </div>
                    {c.notes && <p className="mt-1 text-xs text-muted-foreground">{c.notes}</p>}
                  </div>
                </label>
              ))}
            </div>
          </RadioGroup>
        )}
        {discoveryStage === 'done' && contacts.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nothing usable was found on the site. Try adding a company email manually in the queue after
            drafting.
          </p>
        )}
      </StepCard>

      {/* Step 3: channel + drafts */}
      <StepCard step={3} title="Pick a channel and draft" done={stage === 'reviewing'} doneLabel="Drafted">
        {stage === 'draft' && (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <ChannelToggle
                active={channels.includes('email')}
                onClick={() => toggleChannel('email')}
                icon={<Mail className="size-4" />}
                label="Email"
                hint={selectedContact?.email ?? 'no email found — you can type one in the queue'}
              />
              <ChannelToggle
                active={channels.includes('whatsapp')}
                onClick={() => toggleChannel('whatsapp')}
                icon={<MessageCircle className="size-4" />}
                label="WhatsApp"
                hint={selectedContact?.whatsapp_number ?? 'no number found — you can type one in the queue'}
              />
              <ChannelToggle
                active={channels.includes('sms')}
                onClick={() => toggleChannel('sms')}
                icon={<MessageSquare className="size-4" />}
                label="SMS"
                hint={selectedContact?.whatsapp_number ?? 'no phone number found — type one in the queue'}
              />
              <ChannelToggle
                active={channels.includes('phone')}
                onClick={() => toggleChannel('phone')}
                icon={<Phone className="size-4" />}
                label="Phone call"
                hint={selectedContact?.whatsapp_number ?? 'no phone number found — type one in the queue'}
              />
              <ChannelToggle
                active={channels.includes('linkedin')}
                onClick={() => toggleChannel('linkedin')}
                icon={<LinkedinIcon className="size-4" />}
                label="LinkedIn"
                hint={selectedContact?.linkedin_url ?? 'no LinkedIn found'}
              />
              <ChannelToggle
                active={channels.includes('facebook')}
                onClick={() => toggleChannel('facebook')}
                icon={<FacebookIcon className="size-4" />}
                label="Facebook"
                hint={selectedContact?.facebook_url ?? 'no Facebook found'}
              />
              <ChannelToggle
                active={channels.includes('instagram')}
                onClick={() => toggleChannel('instagram')}
                icon={<InstagramIcon className="size-4" />}
                label="Instagram"
                hint={selectedContact?.instagram_url ?? 'no Instagram found'}
              />
            </div>
            {!selectedContact && <p className="text-sm text-muted-foreground">Select a contact above to enable channels.</p>}
            <Button className="w-full sm:w-auto" onClick={generateDrafts} disabled={!canDraft}>
              <Sparkles className="size-4" /> Generate draft
            </Button>
          </div>
        )}

        {stage === 'reviewing' && (
          <div className="space-y-4">
            {drafts.map((d, i) => (
              <DraftEditor
                key={`${d.channel}-${i}`}
                channel={d.channel}
                subject={d.subject}
                body={d.body}
                onSubject={(s) => setDrafts((ds) => ds.map((x, idx) => (idx === i ? { ...x, subject: s } : x)))}
                onBody={(b) => setDrafts((ds) => ds.map((x, idx) => (idx === i ? { ...x, body: b } : x)))}
              />
            ))}
            <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Saving adds these to the Review & Send queue. Sending stays fully manual — one human click per message.
              </p>
              <div className="flex gap-2">
                <Button className="flex-1 sm:flex-none" variant="outline" onClick={() => setStage('draft')}>
                  Back
                </Button>
                <Button className="flex-1 sm:flex-none" onClick={saveToQueue} disabled={saving}>
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  Save to queue
                </Button>
              </div>
            </div>
          </div>
        )}
      </StepCard>

      {stage === 'reviewing' && (
        <p className="text-center text-sm text-muted-foreground">
          Saved drafts appear in the <Link to="/queue" className="text-primary underline-offset-2 hover:underline">Review & Send queue</Link>.
        </p>
      )}
    </div>
  )
}

function StepCard({
  step,
  title,
  done,
  doneLabel,
  children,
}: {
  step: number
  title: string
  done: boolean
  doneLabel: string
  children: React.ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <CardTitle className="flex items-center gap-3 text-base">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
            {done ? <Check className="size-3.5" /> : step}
          </span>
          {title}
        </CardTitle>
        {done && (
          <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/15 text-emerald-600">
            {doneLabel}
          </Badge>
        )}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

function ChannelToggle({
  active,
  onClick,
  disabled,
  icon,
  label,
  hint,
}: {
  active: boolean
  onClick: () => void
  disabled?: boolean
  icon: React.ReactNode
  label: string
  hint?: string | null
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center gap-2 rounded-lg border p-3 text-left transition-colors ${
        active ? 'border-primary bg-primary/5' : ''
      } ${disabled ? 'cursor-not-allowed opacity-50' : 'hover:border-primary/60'}`}
    >
      {icon}
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{hint ?? 'unavailable'}</span>
      </span>
    </button>
  )
}

const CHANNEL_ICONS: Record<Channel, React.ReactNode> = {
  email: <Mail className="size-4" />,
  whatsapp: <MessageCircle className="size-4" />,
  linkedin: <LinkedinIcon className="size-4" />,
  facebook: <FacebookIcon className="size-4" />,
  instagram: <InstagramIcon className="size-4" />,
  sms: <MessageSquare className="size-4" />,
  phone: <Phone className="size-4" />,
}

function DraftEditor({
  channel,
  subject,
  body,
  onSubject,
  onBody,
}: {
  channel: Channel
  subject: string | null
  body: string
  onSubject: (s: string) => void
  onBody: (b: string) => void
}) {
  return (
    <div className="rounded-lg border p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-medium">
        {CHANNEL_ICONS[channel]}
        {channel === 'email' ? 'Email draft' : channel === 'phone' ? 'Call script' : `${channel[0].toUpperCase()}${channel.slice(1)} draft`}
      </div>
      {channel === 'email' && subject != null && (
        <div className="space-y-1.5">
          <Label className="text-xs">Subject</Label>
          <Input value={subject} onChange={(e) => onSubject(e.target.value)} />
        </div>
      )}
      <div className="mt-2 space-y-1.5">
        <Label className="text-xs">{channel === 'phone' ? 'Script' : 'Message'}</Label>
        <Textarea value={body} onChange={(e) => onBody(e.target.value)} rows={9} className="font-mono text-xs" />
      </div>
    </div>
  )
}
