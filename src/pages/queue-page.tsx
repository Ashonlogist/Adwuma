import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Building2,
  Check,
  ExternalLink,
  Inbox,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { FacebookIcon, InstagramIcon, LinkedinIcon } from '@/components/brand-icons'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ConfidenceBadge } from '@/components/confidence-badge'
import { PageHeader } from '@/components/page-header'
import * as db from '@/lib/db'
import { formatRelative } from '@/lib/format'
import { CHANNEL_DETAIL, CHANNEL_LABELS } from '@/lib/constants'
import type { ApplicationWithRelations, Channel } from '@/lib/types'

const digits = (s: string) => s.replace(/[^\d]/g, '')

const waLink = (number: string, text: string) =>
  `https://wa.me/${digits(number)}?text=${encodeURIComponent(text)}`

const mailtoLink = (email: string, subject: string, body: string) =>
  `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`

const CHANNEL_BADGE: Record<Channel, { icon: React.ReactNode; label: string; className: string }> = {
  email: { icon: <Mail className="size-3" />, label: 'Email', className: 'text-sky-600' },
  whatsapp: { icon: <MessageCircle className="size-3" />, label: 'WhatsApp', className: 'text-emerald-600' },
  linkedin: { icon: <LinkedinIcon className="size-3" />, label: 'LinkedIn', className: 'text-blue-600' },
  facebook: { icon: <FacebookIcon className="size-3" />, label: 'Facebook', className: 'text-indigo-600' },
  instagram: { icon: <InstagramIcon className="size-3" />, label: 'Instagram', className: 'text-pink-600' },
  sms: { icon: <MessageSquare className="size-3" />, label: 'SMS', className: 'text-slate-600' },
  phone: { icon: <Phone className="size-3" />, label: 'Phone call', className: 'text-violet-600' },
}

export function QueuePage() {
  const [drafts, setDrafts] = useState<ApplicationWithRelations[]>([])
  const [loading, setLoading] = useState(true)
  const [quickMode, setQuickMode] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [gmail, setGmail] = useState<{ email: string } | null>(null)
  const [sending, setSending] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        setDrafts(await db.listApplications('drafted'))
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load queue')
      } finally {
        setLoading(false)
      }
    })()
    db.listGmailAccount().then(setGmail).catch(() => {})
  }, [])

  const current = quickMode ? drafts[cursor] ?? null : null

  async function markSent(app: ApplicationWithRelations) {
    await db.updateApplication(app.id, {
      status: 'sent',
      sent_at: new Date().toISOString(),
    })
    setDrafts((ds) => ds.filter((d) => d.id !== app.id))
    if (quickMode) setCursor((c) => Math.max(0, c))
  }

  async function discard(app: ApplicationWithRelations) {
    await db.deleteApplication(app.id)
    setDrafts((ds) => ds.filter((d) => d.id !== app.id))
    if (quickMode) setCursor((c) => Math.max(0, c))
  }

  function sendLink(app: ApplicationWithRelations): string {
    const contact = app.contact
    if (app.channel === 'email' && contact?.email) {
      return mailtoLink(contact.email, app.draft_subject ?? '', app.draft_body)
    }
    if (app.channel === 'whatsapp' && contact?.whatsapp_number) {
      return waLink(contact.whatsapp_number, app.draft_body)
    }
    if (app.channel === 'sms' && contact?.whatsapp_number) {
      return `sms:${digits(contact.whatsapp_number)}?body=${encodeURIComponent(app.draft_body)}`
    }
    if (app.channel === 'phone' && contact?.whatsapp_number) {
      return `tel:${digits(contact.whatsapp_number)}`
    }
    return '#'
  }

  async function onApprove(app: ApplicationWithRelations) {
    if (app.channel === 'email' && gmail) {
      setSending(app.id)
      try {
        await db.sendApplicationViaGmail(app.id)
        setDrafts((ds) => ds.filter((d) => d.id !== app.id))
        if (quickMode) setCursor((c) => Math.max(0, c))
        toast.success(`Sent from ${gmail.email} — replies will show up in the Tracker automatically.`)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gmail send failed')
      } finally {
        setSending(null)
      }
      return
    }
    const link = sendLink(app)
    const manualChannel = app.channel === 'linkedin' || app.channel === 'facebook' || app.channel === 'instagram'
    if (manualChannel) {
      // Manual platform send (LinkedIn/Facebook/Instagram) — copy, mark sent, done by the human.
      try {
        await navigator.clipboard.writeText(app.draft_body)
      } catch {
        // clipboard unavailable — still allow the manual flow
      }
      await markSent(app)
      toast.success(
        `Message copied to your clipboard — paste it into ${CHANNEL_LABELS[app.channel] ?? 'the platform'} and send.`,
      )
      return
    }
    if (link === '#') {
      toast.error('No recipient for this channel yet — tap Edit, type the email/number, save, then Approve & send.')
      return
    }
    await markSent(app)
    window.open(link, '_blank', 'noopener')
    toast.success(`Opening ${CHANNEL_LABELS[app.channel] ?? 'your app'} with the drafted message — hit send there.`)
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16 text-muted-foreground">
        <Loader2 className="size-6 animate-spin" />
      </div>
    )
  }

  if (drafts.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Review & Send" description="Drafts awaiting your human approval." />
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Inbox className="size-10 text-muted-foreground" />
            <div>
              <p className="font-medium">Queue is empty</p>
              <p className="text-sm text-muted-foreground">
                Draft outreach from the <Link to="/jobs" className="text-primary underline-offset-2 hover:underline">job feed</Link> to build your queue.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Review & Send"
        description="Every message here is drafted by AI and sent by you — one human click per message, always."
        actions={
          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={quickMode}
                onChange={(e) => {
                  setQuickMode(e.target.checked)
                  setCursor(0)
                }}
              />
              Quick mode — one at a time
            </label>
            <Badge variant="secondary">{drafts.length} pending</Badge>
          </div>
        }
      />

      {quickMode && current ? (
        <div className="mx-auto max-w-2xl">
          <div className="mb-3 flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {cursor + 1} of {drafts.length}
            </span>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" disabled={cursor === 0} onClick={() => setCursor((c) => c - 1)}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={cursor >= drafts.length - 1} onClick={() => setCursor((c) => c + 1)}>
                Next
              </Button>
            </div>
          </div>
          <QueueCard
            app={current}
            onApprove={() => onApprove(current)}
            onDiscard={() => discard(current)}
            sending={sending === current.id}
            gmailEmail={gmail?.email ?? null}
            onSaved={(updated) => {
              setDrafts((ds) => ds.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)))
            }}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {drafts.map((app) => (
            <QueueCard
              key={app.id}
              app={app}
              onApprove={() => onApprove(app)}
              onDiscard={() => discard(app)}
              sending={sending === app.id}
              gmailEmail={gmail?.email ?? null}
              onSaved={(updated) => {
                setDrafts((ds) => ds.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)))
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

const DEST_FIELD: Record<Channel, 'email' | 'whatsapp_number' | 'linkedin_url' | 'facebook_url' | 'instagram_url' | null> = {
  email: 'email',
  whatsapp: 'whatsapp_number',
  sms: 'whatsapp_number',
  phone: 'whatsapp_number',
  linkedin: 'linkedin_url',
  facebook: 'facebook_url',
  instagram: 'instagram_url',
}

function QueueCard({
  app,
  onApprove,
  onDiscard,
  onSaved,
  sending,
  gmailEmail,
}: {
  app: ApplicationWithRelations
  onApprove: () => void
  onDiscard: () => void
  onSaved: (updated: ApplicationWithRelations) => void
  sending: boolean
  gmailEmail: string | null
}) {
  const [editing, setEditing] = useState(false)
  const [subject, setSubject] = useState(app.draft_subject ?? '')
  const [body, setBody] = useState(app.draft_body)
  const contact = app.contact
  const destField = DEST_FIELD[app.channel]
  const [recipient, setRecipient] = useState<string>(() => {
    const v = destField && contact ? (contact[destField] as string | null | undefined) ?? '' : ''
    return v
  })
  const [saving, setSaving] = useState(false)
  const channelDest =
    app.channel === 'email'
      ? contact?.email ?? 'no email'
      : app.channel === 'whatsapp'
        ? contact?.whatsapp_number ?? 'no WhatsApp'
        : app.channel === 'sms' || app.channel === 'phone'
          ? contact?.whatsapp_number ?? 'no phone number'
          : app.channel === 'linkedin'
            ? contact?.linkedin_url ?? 'no LinkedIn'
            : app.channel === 'facebook'
              ? contact?.facebook_url ?? 'no Facebook'
              : contact?.instagram_url ?? 'no Instagram'

  async function saveEdit() {
    setSaving(true)
    try {
      const newRecipient = recipient.trim()
      let updatedContact = contact
      if (contact && destField && newRecipient && newRecipient !== contact[destField]) {
        await db.updateContact(contact.id, { [destField]: newRecipient })
        updatedContact = { ...contact, [destField]: newRecipient }
      }
      await db.updateApplication(app.id, {
        draft_subject: app.channel === 'email' ? subject : null,
        draft_body: body,
      })
      onSaved({ ...app, draft_subject: subject, draft_body: body, contact: updatedContact })
      setEditing(false)
      toast.success('Draft updated.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{app.job?.title ?? 'Speculative outreach'}</span>
              <Badge variant="outline" className={`gap-1 ${CHANNEL_BADGE[app.channel]?.className ?? ''}`}>
                {CHANNEL_BADGE[app.channel]?.icon}
                {CHANNEL_BADGE[app.channel]?.label}
              </Badge>
              {contact && <ConfidenceBadge confidence={contact.confidence} />}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <Building2 className="size-3.5" /> {app.company?.name ?? app.job?.company_name ?? 'Unknown company'}
              </span>
              <span>{channelDest}</span>
              {contact?.name && (
                <span>
                  to {contact.name}
                  {contact.role_title ? ` (${contact.role_title})` : ''}
                </span>
              )}
              <span>drafted {formatRelative(app.created_at)}</span>
            </div>
            {contact?.confidence === 'inferred' && (
              <p className="mt-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-700">
                This address was inferred from a name + common email pattern and has not been confirmed. Verify
                before sending.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
              {editing ? <X className="size-4" /> : <Pencil className="size-4" />}
              {editing ? 'Cancel' : 'Edit'}
            </Button>
            <Button variant="ghost" size="sm" onClick={onDiscard}>
              <Trash2 className="size-4" /> Discard
            </Button>
            <Button size="sm" onClick={onApprove} disabled={sending}>
              {sending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              {sending ? 'Sending…' : 'Approve & send'}
            </Button>
          </div>
        </div>

        {editing ? (
          <div className="mt-4 space-y-3 border-t pt-4">
            <div className="space-y-1.5">
              <Label>Recipient</Label>
              <Input
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder={destField ? `Type the ${CHANNEL_LABELS[app.channel] ?? 'channel'} address…` : 'No destination field for this channel'}
                disabled={!destField}
              />
              {!recipient && (
                <p className="text-xs text-amber-600">
                  No address was found for this channel — type the recipient so Approve &amp; send works.
                </p>
              )}
            </div>
            {app.channel === 'email' && (
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Message</Label>
              <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className="font-mono text-xs" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={saveEdit} disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" />}
                <Save className="size-4" /> Save
              </Button>
            </div>
          </div>
        ) : (
          <>
            {app.channel === 'email' && app.draft_subject && (
              <p className="mt-3 text-sm font-medium">Subject: {app.draft_subject}</p>
            )}
            <p className="mt-1 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">{app.draft_body}</p>
          </>
        )}

        <p className="mt-3 flex items-center gap-1 text-xs text-muted-foreground">
          <ExternalLink className="size-3" />
          {app.channel === 'email' && gmailEmail
            ? `Approve & send delivers this from ${gmailEmail} — replies are tracked automatically.`
            : `${CHANNEL_DETAIL[app.channel] ?? CHANNEL_DETAIL.email} You complete the final send.`}
        </p>
      </CardContent>
    </Card>
  )
}
