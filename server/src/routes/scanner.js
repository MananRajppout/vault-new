import { Router } from 'express'
import { query, getOne, getMany } from '../db/index.js'
import https from 'https'

const router = Router()

// ── FETCH HELPER ──────────────────────────────────────────────────────
function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const opts = {
      hostname: u.hostname, path: u.pathname + u.search,
      method: 'GET', headers: { 'User-Agent': 'POM-Vault/2.0', 'Accept': 'application/json' }
    }
    const req = https.request(opts, res => {
      let data = ''
      res.on('data', d => data += d)
      res.on('end', () => resolve(data))
    })
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('Timeout')) })
    req.on('error', reject)
    req.end()
  })
}

// ── AI NEWS MONITOR ───────────────────────────────────────────────────
async function checkAINews() {
  const sources = [
    {
      name: 'Anthropic News',
      url: 'https://api.github.com/repos/anthropics/anthropic-sdk-python/releases',
      parse: (data) => {
        const releases = JSON.parse(data).slice(0, 3)
        return releases.map(r => ({
          title: r.name || r.tag_name,
          summary: (r.body || '').slice(0, 300),
          url: r.html_url,
          date: r.published_at,
          source: 'Anthropic'
        }))
      }
    },
    {
      name: 'OpenAI News',
      url: 'https://api.github.com/repos/openai/openai-python/releases',
      parse: (data) => {
        const releases = JSON.parse(data).slice(0, 3)
        return releases.map(r => ({
          title: r.name || r.tag_name,
          summary: (r.body || '').slice(0, 300),
          url: r.html_url,
          date: r.published_at,
          source: 'OpenAI'
        }))
      }
    },
    {
      name: 'HuggingFace Models',
      url: 'https://huggingface.co/api/models?sort=lastModified&direction=-1&limit=5',
      parse: (data) => {
        const models = JSON.parse(data)
        return models.map(m => ({
          title: m.id,
          summary: `New model: ${m.id} by ${m.author || 'unknown'} — ${m.downloads || 0} downloads`,
          url: `https://huggingface.co/${m.id}`,
          date: m.lastModified,
          source: 'HuggingFace'
        }))
      }
    }
  ]

  const findings = []
  for (const source of sources) {
    try {
      const data = await fetchUrl(source.url)
      const items = source.parse(data)
      findings.push(...items)
    } catch(e) {
      findings.push({ title: `${source.name} check failed`, summary: e.message, source: source.name, date: new Date() })
    }
  }
  return findings
}

// ── PROJECT SCANNER ───────────────────────────────────────────────────
async function scanProject(repo, userId) {
  const findings = []

  // Check for pending push approvals
  const pendingPushes = await getMany(
    "SELECT COUNT(*) as cnt FROM push_approvals WHERE repo=$1 AND status='pending'",
    [repo]
  )
  if (pendingPushes[0]?.cnt > 0) {
    findings.push({ type: 'warning', title: 'Pending Pushes', message: `${pendingPushes[0].cnt} pushes waiting for approval in ${repo}`, repo })
  }

  // Check for stale repo (no commits in 7 days)
  const lastCommit = await getOne(
    'SELECT created_at FROM commits WHERE repo=$1 ORDER BY created_at DESC LIMIT 1',
    [repo]
  )
  if (lastCommit) {
    const daysSince = (Date.now() - new Date(lastCommit.created_at).getTime()) / 86400000
    if (daysSince > 7) {
      findings.push({ type: 'info', title: 'Stale Repo', message: `${repo} has no commits in ${Math.floor(daysSince)} days`, repo })
    }
  }

  // Check for missing docs (Rule 22)
  const DOC_12 = ['discussion-brief','tech-brief','blueprint','figma-ux-spec',
    'instruction-manual','automation-guide','api-docs','db-schema',
    'security-doc','deployment-guide','testing-doc','changelog']
  const existingDocs = await getMany('SELECT type FROM notes WHERE repo=$1', [repo])
  const existingTypes = existingDocs.map(d => d.type)
  const missingDocs = DOC_12.filter(t => !existingTypes.includes(t))
  if (missingDocs.length > 0) {
    findings.push({
      type: 'warning',
      title: 'Missing Docs (Rule 22)',
      message: `${repo} missing: ${missingDocs.join(', ')}`,
      repo
    })
  }

  // Check for failed background tasks
  const failedTasks = await getMany(
    "SELECT instruction FROM bg_tasks WHERE repo=$1 AND status='failed' AND created_by=$2 ORDER BY created_at DESC LIMIT 3",
    [repo, userId]
  )
  if (failedTasks.length > 0) {
    findings.push({
      type: 'error',
      title: 'Failed Tasks',
      message: `${failedTasks.length} background tasks failed in ${repo}`,
      repo
    })
  }

  return findings
}

// ── ROUTES ────────────────────────────────────────────────────────────

// GET /api/scanner/findings — all current findings
router.get('/findings', async (req, res) => {
  try {
    const findings = await getMany(
      'SELECT * FROM scanner_findings WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100',
      [req.user.id]
    )
    res.json(findings)
  } catch(e) { res.status(500).json({ error: e.message }) }
})

// POST /api/scanner/run — manually trigger full scan
router.post('/run', async (req, res) => {
  try {
    // Mark as running
    await query(
      "INSERT INTO scanner_runs (owner_id, status) VALUES ($1, 'running') ON CONFLICT DO NOTHING",
      [req.user.id]
    ).catch(() => {})

    res.json({ ok: true, message: 'Scan started — check /findings in a few seconds' })

    // Run async
    setImmediate(async () => {
      try {
        const allFindings = []

        // 1. Scan all repos
        const repos = await getMany('SELECT name FROM repos', [])
        for (const repo of repos) {
          const rf = await scanProject(repo.name, req.user.id)
          allFindings.push(...rf)
        }

        // 2. Check AI news
        const news = await checkAINews()
        news.forEach(n => allFindings.push({
          type: 'ai_news',
          title: n.title,
          message: n.summary,
          source: n.source,
          url: n.url,
          date: n.date
        }))

        // 3. Check pending users
        const pendingUsers = await getMany("SELECT COUNT(*) as cnt FROM users WHERE status='pending'", [])
        if (pendingUsers[0]?.cnt > 0) {
          allFindings.push({
            type: 'warning',
            title: 'Pending User Approvals',
            message: `${pendingUsers[0].cnt} users waiting for account approval`
          })
        }

        // 4. Check failed bg tasks (any)
        const failedBg = await getMany(
          "SELECT COUNT(*) as cnt FROM bg_tasks WHERE created_by=$1 AND status='failed'",
          [req.user.id]
        )
        if (failedBg[0]?.cnt > 0) {
          allFindings.push({
            type: 'error',
            title: 'Failed Background Tasks',
            message: `${failedBg[0].cnt} background tasks have failed`
          })
        }

        // Clear old findings and save new
        await query('DELETE FROM scanner_findings WHERE owner_id=$1', [req.user.id])
        for (const f of allFindings) {
          await query(
            `INSERT INTO scanner_findings (owner_id, type, title, message, repo, source, url)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [req.user.id, f.type||'info', f.title, f.message, f.repo||null, f.source||null, f.url||null]
          ).catch(() => {})
        }

        await query("UPDATE scanner_runs SET status='completed', completed_at=NOW(), finding_count=$1 WHERE owner_id=$2", [allFindings.length, req.user.id]).catch(() => {})
      } catch(e) {
        await query("UPDATE scanner_runs SET status='failed' WHERE owner_id=$1", [req.user.id]).catch(() => {})
      }
    })
  } catch(e) { res.status(500).json({ error: e.message }) }
})

// GET /api/scanner/status — last run info
router.get('/status', async (req, res) => {
  try {
    const run = await getOne(
      'SELECT * FROM scanner_runs WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 1',
      [req.user.id]
    )
    const count = await getOne(
      'SELECT COUNT(*) as cnt FROM scanner_findings WHERE owner_id=$1',
      [req.user.id]
    )
    res.json({ last_run: run, finding_count: count?.cnt || 0 })
  } catch(e) { res.status(500).json({ error: e.message }) }
})

// DELETE /api/scanner/findings/:id — dismiss a finding
router.delete('/findings/:id', async (req, res) => {
  try {
    await query('DELETE FROM scanner_findings WHERE id=$1 AND owner_id=$2', [req.params.id, req.user.id])
    res.json({ deleted: true })
  } catch(e) { res.status(500).json({ error: e.message }) }
})

export default router
