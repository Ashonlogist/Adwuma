import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  Check,
  Globe,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react'
import { FacebookIcon, InstagramIcon, LinkedinIcon } from '@/components/brand-icons'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PageHeader } from '@/components/page-header'
import { ConfidenceBadge } from '@/components/confidence-badge'
import { useAppState } from '@/hooks/use-app-state'
import * as db from '@/lib/db'
import * as ai from '@/lib/ai'
import { formatRelative } from '@/lib/format'
import type { Channel, ContactWithCompany, DraftedMessage, TargetCompanyWithCompany, Company } from '@/lib/types'

export function TargetsPage() {
  const { profile } = useAppState()
  const [targets, setTargets] = useState<TargetCompanyWithCompany[]>([])
  const [companies, setCompanies] = useState<Company[]>([])
  const [loading, setLoading] = useState(true)
  const [addOpen, setAddOpen] = useState(false)
  const [outreachTarget, setOutreachTarget] = useState<TargetCompanyWithCompany | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const [t, c] = await Promise.all([db.listTargetCompanies(), db.listCompanies()])
        setTargets(t)
        setCompanies(c)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load targets')
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  async function checkNow(t: TargetCompanyWithCompany) {
    await db.updateTargetCompany(t.id, { last_checked_at: new Date().toISOString() })
    setTargets((ts) =>
      ts.map((x) => (x.id === t.id ? { ...x, last_checked_at: new Date().toISOString() } : x)),
    )
    toast.success('Marked as checked — ingestion will look for new postings on the next scheduled run.')
  }

  async function remove(t: TargetCompanyWithCompany) {
    await db.removeTargetCompany(t.id)
    setTargets((ts) => ts.filter((x) => x.id !== t.id))
  }

  function openOutreach(t: TargetCompanyWithCompany) {
    if (!profile) {
      toast.error('Set up your profile first.')
      return
    }
    setOutreachTarget(t)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Target Companies"
        description="Companies and employers worth a direct, speculative outreach — even with no open posting."
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="size-4" /> Add target
          </Button>
        }
      />

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-6 animate-spin" />
        </div>
      ) : targets.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Target className="size-10 text-muted-foreground" />
            <div>
              <p className="font-medium">No target companies yet</p>
              <p className="text-sm text-muted-foreground">
                Add the employers you most want to work for. Adwuma Wura will check their careers pages and help you
                write a proactive outreach.
              </p>
            </div>
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="size-4" /> Add target
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {targets.map((t) => (
            <Card key={t.id}>
              <CardContent className="pt-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold">{t.company?.name ?? 'Unknown'}</h3>
                      <Badge variant="secondary">P{t.priority}</Badge>
                      {t.country && <Badge variant="outline">{t.country}</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      {t.company?.website && (
                        <a href={t.company.website} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-primary underline-offset-2 hover:underline">
                          <Globe className="size-3.5" /> {t.company.website}
                        </a>
                      )}
                      <span>{t.last_checked_at ? `Checked ${formatRelative(t.last_checked_at)}` : 'Never checked'}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => checkNow(t)}>
                      <RefreshCw className="size-4" /> Check now
                    </Button>
                    <Button size="sm" onClick={() => openOutreach(t)}>
                      <Sparkles className="size-4" /> Speculative outreach
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => remove(t)} aria-label="Remove target">
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
                {t.company?.notes && <p className="mt-2 text-sm text-muted-foreground">{t.company.notes}</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <AddTargetDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        companies={companies}
        onAdded={(t) => {
          setTargets((ts) => [...ts, t])
          setAddOpen(false)
        }}
      />

      {outreachTarget && profile && (
        <OutreachDialog
          target={outreachTarget}
          onClose={() => setOutreachTarget(null)}
          onSaved={() => {
            setOutreachTarget(null)
            toast.success('Speculative outreach saved to the Review & Send queue.')
          }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Add target dialog
// ---------------------------------------------------------------------------

function AddTargetDialog({
  open,
  onOpenChange,
  companies,
  onAdded,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  companies: Company[]
  onAdded: (t: TargetCompanyWithCompany) => void
}) {
  const [name, setName] = useState('')
  const [website, setWebsite] = useState('')
  const [country, setCountry] = useState('')
  const [priority, setPriority] = useState(3)
  const [busy, setBusy] = useState(false)

  async function submit() {
    if (!name.trim()) {
      toast.error('Company name is required.')
      return
    }
    setBusy(true)
    try {
      const existing = companies.find((c) => c.name.toLowerCase() === name.trim().toLowerCase())
      const company = existing ?? (await db.ensureCompany({ name: name.trim(), website: website.trim() || null, country: country.trim() || null }))
      const row = await db.addTargetCompany({
        company_id: company.id,
        country: country.trim() || company.country || null,
        priority,
      })
      onAdded({ ...row, company })
      toast.success('Target added.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add target')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a target company</DialogTitle>
          <DialogDescription>
            Companies and employers that fit your profile — reach out to them directly even without a listed opening.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Company name *</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. SmartFix Service Centers" list="known-companies" />
            <datalist id="known-companies">
              {companies.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Website</Label>
              <Input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" />
            </div>
            <div className="space-y-2">
              <Label>Country</Label>
              <Input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="UAE" />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Priority (1 = highest)</Label>
            <select
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value))}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              {[1, 2, 3, 4, 5].map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            Add target
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Speculative outreach dialog
// ---------------------------------------------------------------------------

function OutreachDialog({
  target,
  onClose,
  onSaved,
}: {
  target: TargetCompanyWithCompany
  onClose: () => void
  onSaved: () => void
}) {
  const { profile } = useAppState()
  const [contacts, setContacts] = useState<ContactWithCompany[]>([])
  const [contactId, setContactId] = useState<string | null>(null)
  const [channels, setChannels] = useState<Channel[]>(['email'])
  const [drafts, setDrafts] = useState<DraftedMessage[]>([])
  const [stage, setStage] = useState<'contacts' | 'draft' | 'reviewing'>('contacts')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void (async () => {
      try {
        const found = await db.listContacts(target.company_id)
        const withCompany = found.map((c) => ({ ...c, company: target.company }))
        setContacts(withCompany)
        if (withCompany.length) setContactId(withCompany[0].id)
        if (!withCompany.length) {
          // Discover on the fly so speculative outreach always has a destination.
          const discovered = await ai.discoverContacts(target.company!)
          const saved = []
          for (const c of discovered) {
            saved.push(
              await db.upsertContact({
                company_id: target.company_id,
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
                company_id: target.company_id,
                email: null,
                whatsapp_number: null,
                name: target.company!.name,
                role_title: 'General contact',
                confidence: 'found',
                source_url: null,
                notes: 'No email or number was found on the website — type a recipient in the Review & Send queue.',
              }),
            )
          }
          setContacts(saved.map((c) => ({ ...c, company: target.company })))
          setContactId(saved[0]?.id ?? null)
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not load contacts')
      }
    })()
  }, [target])

  const contact = contacts.find((c) => c.id === contactId) ?? null

  function toggleChannel(channel: Channel) {
    setChannels((c) => (c.includes(channel) ? c.filter((x) => x !== channel) : [...c, channel]))
  }

  async function generate() {
    if (!profile || !contact) return
    setBusy(true)
    try {
      const msgs = await ai.draftMessages(profile, null, contact, {
        channels,
        speculative: true,
      })
      setDrafts(msgs)
      setStage('reviewing')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not draft')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!target) return
    setBusy(true)
    try {
      for (const d of drafts) {
        await db.createApplication({
          job_id: null,
          contact_id: contact?.id ?? null,
          company_id: target.company_id,
          channel: d.channel,
          draft_subject: d.subject,
          draft_body: d.body,
        })
      }
      onSaved()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Speculative outreach to {target.company?.name}</DialogTitle>
          <DialogDescription>
            No listed opening — a proactive, human note. This goes through the review queue before sending.
          </DialogDescription>
        </DialogHeader>

        {stage === 'contacts' && (
          <div className="space-y-3">
            <Label>Choose a contact</Label>
            {contacts.length === 0 && <p className="text-sm text-muted-foreground">Loading contacts…</p>}
            <div className="space-y-2">
              {contacts.map((c) => (
                <label
                  key={c.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm ${contactId === c.id ? 'border-primary' : ''}`}
                >
                  <input
                    type="radio"
                    name="outreach-contact"
                    checked={contactId === c.id}
                    onChange={() => setContactId(c.id)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{c.name ?? target.company?.name}</span>
                      {c.role_title && <span className="text-muted-foreground">{c.role_title}</span>}
                      <ConfidenceBadge confidence={c.confidence} />
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {c.email && <span className="mr-3 flex items-center gap-1"><Mail className="size-3" /> {c.email}</span>}
                      {c.whatsapp_number && <span className="mr-3 flex items-center gap-1"><MessageCircle className="size-3" /> {c.whatsapp_number}</span>}
                      {c.linkedin_url && <span className="mr-3 flex items-center gap-1"><LinkedinIcon className="size-3" /> LinkedIn</span>}
                      {c.facebook_url && <span className="mr-3 flex items-center gap-1"><FacebookIcon className="size-3" /> Facebook</span>}
                      {c.instagram_url && <span className="mr-3 flex items-center gap-1"><InstagramIcon className="size-3" /> Instagram</span>}
                    </div>
                  </div>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant={channels.includes('email') ? 'default' : 'outline'} size="sm" onClick={() => toggleChannel('email')} title={contact?.email ?? 'no email found — type one in the queue'}>
                <Mail className="size-4" /> Email
              </Button>
              <Button variant={channels.includes('whatsapp') ? 'default' : 'outline'} size="sm" onClick={() => toggleChannel('whatsapp')} title={contact?.whatsapp_number ?? 'no number found — type one in the queue'}>
                <MessageCircle className="size-4" /> WhatsApp
              </Button>
              <Button variant={channels.includes('sms') ? 'default' : 'outline'} size="sm" onClick={() => toggleChannel('sms')} title={contact?.whatsapp_number ?? 'no number found — type one in the queue'}>
                <MessageSquare className="size-4" /> SMS
              </Button>
              <Button variant={channels.includes('phone') ? 'default' : 'outline'} size="sm" onClick={() => toggleChannel('phone')} title={contact?.whatsapp_number ?? 'no number found — type one in the queue'}>
                <Phone className="size-4" /> Phone call
              </Button>
              <Button variant={channels.includes('linkedin') ? 'default' : 'outline'} size="sm" onClick={() => toggleChannel('linkedin')} title={contact?.linkedin_url ?? 'no LinkedIn found'}>
                <LinkedinIcon className="size-4" /> LinkedIn
              </Button>
              <Button variant={channels.includes('facebook') ? 'default' : 'outline'} size="sm" onClick={() => toggleChannel('facebook')} title={contact?.facebook_url ?? 'no Facebook found'}>
                <FacebookIcon className="size-4" /> Facebook
              </Button>
              <Button variant={channels.includes('instagram') ? 'default' : 'outline'} size="sm" onClick={() => toggleChannel('instagram')} title={contact?.instagram_url ?? 'no Instagram found'}>
                <InstagramIcon className="size-4" /> Instagram
              </Button>
            </div>
            <DialogFooter>
              <Button onClick={generate} disabled={!contact || channels.length === 0 || busy}>
                {busy && <Loader2 className="size-4 animate-spin" />}
                <Sparkles className="size-4" /> Generate
              </Button>
            </DialogFooter>
          </div>
        )}

        {stage === 'reviewing' && (
          <div className="space-y-4">
            {drafts.map((d, i) => (
              <div key={i} className="rounded-lg border p-3">
                <p className="mb-2 flex items-center gap-1 text-sm font-medium">
                  {d.channel === 'email' ? <Mail className="size-4" /> : d.channel === 'phone' ? <Phone className="size-4" /> : <MessageCircle className="size-4" />}
                  {d.channel === 'email' ? 'Email draft' : d.channel === 'phone' ? 'Call script' : `${d.channel[0].toUpperCase()}${d.channel.slice(1)} draft`}
                </p>
                {d.channel === 'email' && d.subject && (
                  <p className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Subject:</span> {d.subject}
                  </p>
                )}
                <Textarea
                  value={d.body}
                  rows={8}
                  className="mt-2 font-mono text-xs"
                  onChange={(e) =>
                    setDrafts((ds) => ds.map((x, idx) => (idx === i ? { ...x, body: e.target.value } : x)))
                  }
                />
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setStage('contacts')}>
                Back
              </Button>
              <Button onClick={save} disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" />}
                <Check className="size-4" /> Save to queue
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
