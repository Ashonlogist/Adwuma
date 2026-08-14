import { useState } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { useNavigate } from 'react-router-dom'
import { Loader2, Sparkles, Trash2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { TagInput } from '@/components/tag-input'
import { PageHeader } from '@/components/page-header'
import { useAppState } from '@/hooks/use-app-state'
import * as db from '@/lib/db'
import * as ai from '@/lib/ai'
import {
  DEFAULT_BRANDS,
  DEFAULT_LANGUAGES,
  DEFAULT_SKILL_TAGS,
  RELOCATION_TIMELINES,
  TARGET_COUNTRIES,
} from '@/lib/constants'
import type { CandidateProfile } from '@/lib/types'

const profileSchema = z.object({
  full_name: z.string().min(1, 'Full name is required'),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  phone: z.string().optional(),
  whatsapp: z.string().optional(),
  passport_country: z.string().optional(),
  passport_expiry: z.string().optional(),
  passport_number: z.string().optional(),
  primary_trade: z.string().min(1, 'Tell us your main trade'),
  skills: z.array(z.string()),
  brands: z.array(z.string()),
  years_experience: z.string().optional(),
  certifications: z.array(
    z.object({
      name: z.string(),
      issuer: z.string(),
      expiry: z.string().optional().nullable(),
    }),
  ),
  languages: z.array(z.string()),
  target_countries: z.array(z.string()),
  open_to_any_country: z.boolean(),
  relocation_timeline: z.string().optional(),
  salary_floor: z.string().optional(),
  willingness_notes: z.string().optional(),
  bio: z.string().optional(),
  portfolio: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      image_url: z.string().optional().nullable(),
    }),
  ),
})

type ProfileValues = z.infer<typeof profileSchema>

function toValues(p: CandidateProfile | null): ProfileValues {
  return {
    full_name: p?.full_name ?? '',
    email: p?.email ?? '',
    phone: p?.phone ?? '',
    whatsapp: p?.whatsapp ?? '',
    passport_country: p?.passport_country ?? '',
    passport_expiry: p?.passport_expiry ?? '',
    passport_number: p?.passport_number ?? '',
    primary_trade: p?.primary_trade ?? '',
    skills: p?.skills ?? [],
    brands: p?.brands ?? [],
    years_experience: p?.years_experience != null ? String(p.years_experience) : '',
    certifications: p?.certifications ?? [],
    languages: p?.languages ?? [],
    target_countries: p?.target_countries ?? [],
    open_to_any_country: p?.open_to_any_country ?? false,
    relocation_timeline: p?.relocation_timeline ?? '',
    salary_floor: p?.salary_floor != null ? String(p.salary_floor) : '',
    willingness_notes: p?.willingness_notes ?? '',
    bio: p?.bio ?? '',
    portfolio: p?.portfolio ?? [],
  }
}

export function ProfilePage() {
  const { profile, refresh } = useAppState()
  const navigate = useNavigate()
  const isNew = !profile?.full_name
  const [suggesting, setSuggesting] = useState(false)
  const [saving, setSaving] = useState(false)

  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: toValues(profile),
    values: toValues(profile),
  })

  const certs = useFieldArray({ control: form.control, name: 'certifications' })
  const portfolio = useFieldArray({ control: form.control, name: 'portfolio' })

  const { setValue, getValues, control } = form

  async function suggestBio() {
    setSuggesting(true)
    try {
      const v = getValues()
      const stub: CandidateProfile = {
        id: profile?.id ?? '',
        owner_id: profile?.owner_id ?? '',
        full_name: v.full_name,
        email: v.email || null,
        phone: v.phone || null,
        whatsapp: v.whatsapp || null,
        passport_country: v.passport_country || null,
        passport_expiry: v.passport_expiry || null,
        passport_number: v.passport_number || null,
        primary_trade: v.primary_trade,
        skills: v.skills,
        brands: v.brands,
        years_experience: v.years_experience ? Number(v.years_experience) : null,
        certifications: v.certifications,
        languages: v.languages,
        target_countries: v.target_countries,
        open_to_any_country: v.open_to_any_country,
        relocation_timeline: v.relocation_timeline ?? null,
        salary_floor: v.salary_floor ? Number(v.salary_floor) : null,
        willingness_notes: v.willingness_notes ?? null,
        bio: v.bio ?? null,
        portfolio: v.portfolio,
        created_at: '',
        updated_at: '',
      }
      const bio = await ai.suggestBio(stub)
      setValue('bio', bio)
      toast.success('Bio suggested — review and edit as you like.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not suggest a bio')
    } finally {
      setSuggesting(false)
    }
  }

  async function onSave(values: ProfileValues) {
    setSaving(true)
    try {
      const payload: CandidateProfile = {
        id: profile?.id ?? '',
        owner_id: profile?.owner_id ?? '',
        full_name: values.full_name,
        email: values.email || null,
        phone: values.phone || null,
        whatsapp: values.whatsapp || null,
        passport_country: values.passport_country || null,
        passport_expiry: values.passport_expiry || null,
        passport_number: values.passport_number || null,
        primary_trade: values.primary_trade,
        skills: values.skills,
        brands: values.brands,
        years_experience: values.years_experience ? Number(values.years_experience) : null,
        certifications: values.certifications,
        languages: values.languages,
        target_countries: values.target_countries,
        open_to_any_country: values.open_to_any_country,
        relocation_timeline: values.relocation_timeline || null,
        salary_floor: values.salary_floor ? Number(values.salary_floor) : null,
        willingness_notes: values.willingness_notes || null,
        bio: values.bio || null,
        portfolio: values.portfolio,
        created_at: profile?.created_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      await db.saveProfile(payload)
      await refresh()
      toast.success(isNew ? 'Profile created — you can start adding jobs.' : 'Profile saved.')
      if (isNew) navigate('/jobs')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save profile')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={isNew ? 'Set up your profile' : 'My profile'}
        description="Everything Adwuma Wura personalizes against — scoring, contacts and drafts all read from here."
        actions={
          <Button onClick={form.handleSubmit(onSave)} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {isNew ? 'Create profile' : 'Save changes'}
          </Button>
        }
      />

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSave)} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Basics & passport</CardTitle>
              <CardDescription>Who you are and your right to relocate.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={control}
                name="full_name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Full name *</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="Kwame Mensah" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="primary_trade"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Job title / profession *</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="e.g. Electrician, Nurse, Accountant, Driver" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input type="email" {...field} placeholder="you@example.com" />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phone</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="+233 24 000 0000" />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="whatsapp"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>WhatsApp number</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="+233 24 000 0000" />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="passport_country"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Passport country</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="Ghana" />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="passport_expiry"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Passport expiry</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="passport_number"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Passport number</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="Optional" />
                    </FormControl>
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Skills & experience</CardTitle>
              <CardDescription>Used to score relevance and to personalize every draft.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={control}
                name="skills"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Key skills</FormLabel>
                    <FormControl>
                      <TagInput value={field.value} onChange={field.onChange} suggestions={DEFAULT_SKILL_TAGS} />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="brands"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tools, software & brands</FormLabel>
                    <FormControl>
                      <TagInput value={field.value} onChange={field.onChange} suggestions={DEFAULT_BRANDS} />
                    </FormControl>
                  </FormItem>
                )}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={control}
                  name="years_experience"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Years of experience</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={60}
                          {...field}
                          value={field.value ?? ''}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={control}
                  name="languages"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Languages</FormLabel>
                      <FormControl>
                        <TagInput value={field.value} onChange={field.onChange} suggestions={DEFAULT_LANGUAGES} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

              <div>
                <Label className="mb-2 block">Certifications</Label>
                <div className="space-y-2">
                  {certs.fields.map((f, i) => (
                    <div key={f.id} className="flex flex-wrap items-end gap-2">
                      <Input
                        className="flex-1"
                        placeholder="Certification name"
                        {...form.register(`certifications.${i}.name`)}
                      />
                      <Input
                        className="flex-1"
                        placeholder="Issuing body"
                        {...form.register(`certifications.${i}.issuer`)}
                      />
                      <Input
                        type="date"
                        className="w-40"
                        placeholder="Expiry"
                        {...form.register(`certifications.${i}.expiry`)}
                      />
                      <Button type="button" variant="ghost" size="icon" onClick={() => certs.remove(i)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm" onClick={() => certs.append({ name: '', issuer: '', expiry: '' })}>
                    <Plus className="size-4" /> Add certification
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Targets & willingness</CardTitle>
              <CardDescription>Where you are willing to work and your conditions.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={control}
                name="target_countries"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Target countries</FormLabel>
                    <FormControl>
                      <TagInput value={field.value} onChange={field.onChange} suggestions={TARGET_COUNTRIES} />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="open_to_any_country"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <FormLabel>Open to any country</FormLabel>
                      <FormDescription>If on, target-country matching is relaxed.</FormDescription>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={control}
                  name="relocation_timeline"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Relocation timeline</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || undefined}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Choose timeline" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {RELOCATION_TIMELINES.map((t) => (
                            <SelectItem key={t} value={t}>
                              {t}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
                <FormField
                  control={control}
                  name="salary_floor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Salary floor (monthly, USD)</FormLabel>
                      <FormControl>
                        <Input type="number" min={0} {...field} value={field.value ?? ''} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={control}
                name="willingness_notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes on willingness</FormLabel>
                    <FormControl>
                      <Textarea {...field} placeholder="e.g. needs employer to sponsor visa, open to training, etc." rows={2} />
                    </FormControl>
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Bio / pitch</CardTitle>
              <CardDescription>
                The core paragraph that email and WhatsApp drafts pull from. Use the AI suggestion then edit.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <FormField
                control={control}
                name="bio"
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Textarea {...field} rows={5} placeholder="Short, human, specific — who you are as a professional." />
                    </FormControl>
                  </FormItem>
                )}
              />
              <Button type="button" variant="outline" size="sm" onClick={suggestBio} disabled={suggesting}>
                {suggesting ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                Suggest a bio from my profile
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Portfolio</CardTitle>
              <CardDescription>
                Career highlights and examples of your work — referenced in outreach when relevant.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {portfolio.fields.map((f, i) => (
                <div key={f.id} className="rounded-lg border p-3">
                  <div className="flex items-end gap-2">
                    <Input className="flex-1" placeholder="Title, e.g. Project or role you are proud of" {...form.register(`portfolio.${i}.title`)} />
                    <Input className="w-56" placeholder="Photo URL (optional)" {...form.register(`portfolio.${i}.image_url`)} />
                    <Button type="button" variant="ghost" size="icon" onClick={() => portfolio.remove(i)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  <Textarea className="mt-2" rows={2} placeholder="What you did and the outcome" {...form.register(`portfolio.${i}.description`)} />
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => portfolio.append({ title: '', description: '', image_url: '' })}>
                <Plus className="size-4" /> Add portfolio item
              </Button>
            </CardContent>
          </Card>

          <div className="flex justify-end gap-2">
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {isNew ? 'Create profile' : 'Save changes'}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  )
}
