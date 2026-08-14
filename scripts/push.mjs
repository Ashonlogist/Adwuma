// Push the repo to GitHub using isomorphic-git (pure JS — no system git needed).
//
// Usage:
//   GITHUB_TOKEN=<pat> GITHUB_OWNER=<user> GITHUB_REPO=<name> npm run push
//
// Creates the GitHub repo (private) if it doesn't exist, inits the local repo,
// commits everything and pushes the `main` branch over HTTPS.

import fs from 'node:fs'
import path from 'node:path'
import git from 'isomorphic-git'
import http from 'isomorphic-git/http/node'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('..', import.meta.url))

const token = process.env.GITHUB_TOKEN
const owner = process.env.GITHUB_OWNER
const repo = process.env.GITHUB_REPO ?? 'Adwuma'
const branch = process.env.GITHUB_BRANCH ?? 'main'

if (!token) {
  console.error('Missing GITHUB_TOKEN. Create one at https://github.com/settings/tokens')
  process.exit(1)
}
if (!owner || !repo) {
  console.error('Missing GITHUB_OWNER and/or GITHUB_REPO.')
  process.exit(1)
}

const api = 'https://api.github.com'
const gitUrl = `https://github.com/${owner}/${repo}.git`

// 1. Create the repo (private) if it doesn't already exist.
async function ensureRepo() {
  const check = await fetch(`${api}/repos/${owner}/${repo}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
  })
  if (check.ok) {
    console.log(`repo ${owner}/${repo} already exists`)
    return
  }
  const res = await fetch(`${api}/user/repos`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ name: repo, private: true }),
  })
  if (!res.ok) {
    const err = await res.json()
    if (res.status === 404) {
      console.error(
        'Token cannot create repos. Use a fine-grained token with "Administration" write on a target repo, or create the repo on github.com first.',
      )
      process.exit(1)
    }
    console.error(`repo create failed (${res.status}):`, JSON.stringify(err).slice(0, 400))
    process.exit(1)
  }
  console.log(`created private repo ${owner}/${repo}`)
}

// 2. Local repo: init, add all, commit.
async function commitAll() {
  const isRepo = fs.existsSync(path.join(dir, '.git'))
  if (!isRepo) {
    await git.init({ fs, dir, defaultBranch: branch })
    console.log(`initialized repo on branch ${branch}`)
  }
  await git.add({ fs, dir, filepath: '.' })
  const commit = await git.commit({
    fs,
    dir,
    author: { name: owner, email: `${owner}@users.noreply.github.com` },
    message: process.env.GITHUB_MESSAGE ?? 'Adwuma: initial commit',
  })
  console.log(`committed ${commit.slice(0, 7)}`)
}

// 3. Push main over HTTPS with the token.
async function pushAll() {
  await git.push({
    fs,
    dir,
    http,
    url: gitUrl,
    ref: branch,
    onAuth: () => ({ username: token, password: 'x-oauth-basic' }),
    onProgress: (p) => {
      if (process.env.VERBOSE) process.stderr.write(`\r${p.phase}: ${p.loaded}/${p.total}`)
    },
  })
  console.log(`pushed ${owner}/${repo} (${branch})`)
}

await ensureRepo()
await commitAll()
await pushAll()
console.log(`\nDone: https://github.com/${owner}/${repo}`)
