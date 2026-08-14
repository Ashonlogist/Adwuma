// Smoke test for the demo-mode data + AI layers (no browser, no backend).
// Run: npm run smoke
// Exercises: profile load/save, job insert+dedupe, scoring, contact discovery,
// drafting, queue creation, tracker statuses, follow-up drafting.

import assert from 'node:assert'

// Minimal localStorage shim for Node.
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
  key: (i) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size
  },
}

const db = await import('../src/lib/db.ts')
const ai = await import('../src/lib/ai.ts')
const { mode } = await import('../src/lib/env.ts')

assert.equal(mode(), 'demo', 'should run in demo mode without env vars')
console.log('✓ demo mode active')

// 1. Profile
let profile = await db.getProfile()
assert.ok(profile?.full_name, 'seeded profile present')
assert.equal(profile.primary_trade.toLowerCase().includes('repair'), true)
console.log('✓ seeded profile loaded')

profile = { ...profile, skills: [...profile.skills, 'test skill'] }
await db.saveProfile(profile)
const reloaded = await db.getProfile()
assert.ok(reloaded.skills.includes('test skill'), 'profile saved')
console.log('✓ profile save/load')

// 2. Jobs + dedupe
const { job, created } = await db.insertJob({
  title: 'Phone Repair Technician',
  company_name: 'Dubai Phone Clinic',
  description: 'Screen and battery replacement',
  source: 'manual',
})
assert.equal(created, true, 'new job created')
const dup = await db.insertJob({
  title: 'Phone Repair Technician',
  company_name: 'Dubai Phone Clinic',
  source: 'manual',
})
assert.equal(dup.created, false, 'duplicate job rejected')
console.log('✓ job insert + dedupe')

// 3. Relevance scoring
const scored = await ai.scoreSingleJob(profile, job)
assert.ok(scored.score >= 0 && scored.score <= 100, 'score in range')
assert.ok(scored.rationale.length > 0, 'rationale present')
console.log(`✓ scoring (score=${scored.score})`)

// 4. Company resolution
const company = await db.ensureCompany({ name: 'Dubai Phone Clinic', country: 'UAE' })
const resolved = await ai.resolveCompany(company.name, company.country)
assert.ok(resolved.website?.includes('example.com'), 'demo website resolved')
console.log('✓ company resolution')

// 5. Contact discovery + confidence flags
const found = await ai.discoverContacts({ ...company, website: resolved.website })
assert.ok(found.length >= 2, 'contacts discovered')
const inferred = found.some((c) => c.confidence === 'found')
assert.ok(inferred)
console.log('✓ contact discovery')

const savedContact = await db.upsertContact({
  company_id: company.id,
  email: found[0].email ?? null,
  whatsapp_number: found[1].whatsapp_number ?? null,
  name: 'Jamil Othman',
  role_title: 'Store Manager',
  confidence: 'inferred',
  source_url: resolved.website,
  notes: 'Inferred from name + domain.',
})
assert.equal(savedContact.confidence, 'inferred')

// 6. Drafting (email + whatsapp)
const drafts = await ai.draftMessages(
  profile,
  job,
  { ...savedContact, company },
  { channels: ['email', 'whatsapp'] },
)
const emailDraft = drafts.find((d) => d.channel === 'email')
const waDraft = drafts.find((d) => d.channel === 'whatsapp')
assert.ok(emailDraft?.subject, 'email has subject')
assert.ok(emailDraft.body.includes('Dubai Phone Clinic'), 'email references company')
assert.ok(waDraft?.body && waDraft.body.length < emailDraft.body.length, 'whatsapp shorter')
console.log('✓ email + whatsapp drafting')

// 6b. Extended channels (phone call script + linkedin/instagram drafts)
const multiDrafts = await ai.draftMessages(
  profile,
  job,
  { ...savedContact, company },
  { channels: ['phone', 'sms', 'linkedin', 'instagram'] },
)
assert.ok(multiDrafts.length === 4, 'all requested channels drafted')
assert.ok(multiDrafts.every((d) => d.subject === null), 'non-email drafts have no subject')
assert.ok(multiDrafts.find((d) => d.channel === 'phone')?.body.length, 'call script drafted')
console.log('✓ phone/sms/linkedin/instagram drafting')

// 7. Save application → queue
const app = await db.createApplication({
  job_id: job.id,
  contact_id: savedContact.id,
  company_id: company.id,
  channel: 'email',
  draft_subject: emailDraft.subject,
  draft_body: emailDraft.body,
})
let list = await db.listApplications('drafted')
assert.ok(list.some((a) => a.id === app.id), 'application in drafted queue')
assert.ok(list[0].job && list[0].company, 'relations joined')
console.log('✓ application created with relations')

// 8. Status transition + follow-up drafting
await db.updateApplication(app.id, { status: 'sent', sent_at: new Date(Date.now() - 8 * 864e5).toISOString() })
const sent = (await db.listApplications('sent')).find((a) => a.id === app.id)
assert.ok(sent, 'status updated to sent')
const followUp = await ai.draftFollowUp(profile, sent)
assert.ok(followUp.body.length > 0, 'follow-up drafted')
console.log('✓ status transition + follow-up')

// 9. Target companies + speculative outreach
const target = await db.addTargetCompany({ company_id: company.id, country: 'UAE', priority: 1 })
const specDrafts = await ai.draftMessages(profile, null, { ...savedContact, company }, { channels: ['email'], speculative: true })
assert.ok(specDrafts[0].subject.toLowerCase().includes('open to work'), 'speculative subject')
await db.updateTargetCompany(target.id, { last_checked_at: new Date().toISOString() })
console.log('✓ target company + speculative outreach')

// 10. On-demand search (Find jobs) — demo returns seeded Adzuna candidates
const candidates = await db.searchJobs('phone repair technician', ['ae'], 20)
assert.ok(candidates.length > 0, 'search returns candidates')
const stub = db.candidateToJob(candidates[0], 0)
assert.ok(stub.id === 'cand-0' && stub.title.length > 0, 'candidate convertible to job')
const searchScores = await ai.rankJobs(profile, candidates.map((c, i) => db.candidateToJob(c, i)))
assert.ok(searchScores.length === candidates.length, 'all candidates scored')
console.log('✓ on-demand job search + scoring')

// 11. RSS feed config edit path (sources carry feeds)
const cfg = await db.getAppConfig()
assert.ok(Array.isArray(cfg?.sources), 'app config has sources')
const withFeed = await db.saveAppConfig({
  sources: (cfg?.sources ?? []).map((s) =>
    s.type === 'rss' ? { ...s, config: { feeds: [{ label: 'Test feed', url: 'https://example.com/feed.xml' }] } } : s,
  ),
})
const rss = withFeed.sources.find((s) => s.type === 'rss')
assert.equal((rss?.config.feeds as Array<{ url: string }> | undefined)?.[0]?.url, 'https://example.com/feed.xml')
console.log('✓ rss feed config saved')

// 12. Ads (monetization) — admin-gated, site-wide; seeded slot visible
assert.equal(await db.isAdmin(), true, 'demo owner is admin')
const ads = await db.listAds('feed')
assert.ok(ads.length > 0 && ads[0].kind === 'sponsored', 'seeded feed ad present')
const createdAd = await db.saveAd({
  kind: 'sponsored',
  placement: 'sidebar',
  title: 'Sidebar test ad',
  body: 'Body',
  cta_label: 'Go',
  cta_url: 'https://example.com/x',
  enabled: true,
  starts_at: null,
  ends_at: null,
})
const updated = await db.saveAd(
  { ...createdAd, title: 'Sidebar test ad v2' },
  createdAd.id,
)
assert.equal(updated.title, 'Sidebar test ad v2', 'ad update round-trips')
await db.deleteAd(createdAd.id)
assert.equal((await db.listAds('sidebar')).some((a) => a.id === createdAd.id), false, 'ad deleted')
console.log('✓ ads saved, updated, deleted')

// 13. Monetization — default donation mode; subscription gated in demo
const siteConfig = await db.getSiteConfig()
assert.equal(siteConfig.monetization_mode, 'donation', 'defaults to donation mode')
assert.equal(await db.mySubscription(), null, 'no subscription in demo')
let subscribeThrew = false
try {
  await db.startSubscription()
} catch {
  subscribeThrew = true
}
assert.equal(subscribeThrew, true, 'subscriptions unavailable in demo mode')
console.log('✓ monetization config + demo gating')

console.log('\nAll smoke tests passed.')
