import { callAI } from '../services/llm.js'
// vault-review — 3 parallel agents review every push (get-code-review style)
import { Router } from 'express'
import { query, getMany, getOne } from '../db/index.js'
import https from 'https'

const router = Router()


const AGENTS = {
  security: {
    name: 'Security Agent', icon: '🔐', color: '#ef4444',
    system: `You are a security code reviewer. Analyze this code diff for:
- Authentication/authorization flaws
- SQL injection, XSS, CSRF vulnerabilities
- Hardcoded secrets or API keys
- Insecure data handling
- Missing input validation
Be specific. List each issue with severity: CRITICAL / HIGH / MEDIUM / LOW.
If no issues found, say "No security issues found."
Format: bullet points, severity labels, specific line references if possible.`
  },
  quality: {
    name: 'Code Quality Agent', icon: '⚙️', color: '#4f6ef7',
    system: `You are a code quality reviewer. Analyze this code diff for:
- Logic errors and bugs
- Missing error handling
- Performance issues
- Code duplication
- Bad naming or unclear code
- Missing edge cases
Be specific. List each issue with severity: BUG / WARNING / SUGGESTION.
If no issues found, say "Code looks clean."
Format: bullet points, severity labels.`
  },
  architecture: {
    name: 'Architecture Agent', icon: '🏗️', color: '#8b5cf6',
    system: `You are an architecture reviewer. Analyze this code diff for:
- Does this follow existing patterns in the codebase?
- Are there better structural approaches?
- Does this create tight coupling or circular dependencies?
- Is this scalable?
- Does it follow separation of concerns?
Be specific and constructive.
Format: bullet points, concise.`
  }
}

// POST /api/review/push/:commitId — run 3-agent review on a push
router.post('/push/:commitId', async (req, res) => {
  try {
    const commit = await getOne('SELECT * FROM commits WHERE id=$1', [req.params.commitId])
    if (!commit) return res.status(404).json({ error: 'Commit not found' })

    // Get diff from push approval if available
    const approval = await getOne(
      'SELECT * FROM push_approvals WHERE commit_id=$1', [req.params.commitId]
    ).catch(() => null)

    const diff = approval?.diff_summary
      ? JSON.stringify(approval.diff_summary)
      : `Commit: ${commit.message}\nRepo: ${commit.repo}\nFiles changed: ${commit.file_count}`

    const diffMsg = `Code diff to review:\n\n${diff}`

    // Run all 3 agents in parallel
    const [secResult, qualResult, archResult] = await Promise.allSettled([
      callAI([{ role: 'user', content: diffMsg }], AGENTS.security.system),
      callAI([{ role: 'user', content: diffMsg }], AGENTS.quality.system),
      callAI([{ role: 'user', content: diffMsg }], AGENTS.architecture.system),
    ])

    const results = {
      security:     { ...AGENTS.security,     result: secResult.status  === 'fulfilled' ? secResult.value  : ('Error: ' + secResult.reason?.message) },
      quality:      { ...AGENTS.quality,      result: qualResult.status === 'fulfilled' ? qualResult.value : ('Error: ' + qualResult.reason?.message) },
      architecture: { ...AGENTS.architecture, result: archResult.status === 'fulfilled' ? archResult.value : ('Error: ' + archResult.reason?.message) },
    }

    // Save to DB
    await query(
      `INSERT INTO review_results (commit_id, repo, results, created_at)
       VALUES ($1,$2,$3,NOW())
       ON CONFLICT (commit_id) DO UPDATE SET results=$3, created_at=NOW()`,
      [req.params.commitId, commit.repo, JSON.stringify(results)]
    )

    // Log
    await query(
      "INSERT INTO audit_log (event,detail,repo) VALUES ('CODE_REVIEW',$1,$2)",
      [`3-agent review completed for commit ${req.params.commitId}`, commit.repo]
    ).catch(() => {})

    res.json({ ok: true, commit_id: req.params.commitId, results })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/review/:commitId — get review results
router.get('/:commitId', async (req, res) => {
  try {
    const r = await getOne('SELECT * FROM review_results WHERE commit_id=$1', [req.params.commitId])
    if (!r) return res.json({ reviewed: false })
    res.json({ reviewed: true, ...r, results: typeof r.results === 'string' ? JSON.parse(r.results) : r.results })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/review/repo/:repo — all reviews for a repo
router.get('/repo/:repo', async (req, res) => {
  try {
    const rows = await getMany(
      'SELECT * FROM review_results WHERE repo=$1 ORDER BY created_at DESC LIMIT 20',
      [req.params.repo]
    )
    res.json(rows.map(r => ({ ...r, results: typeof r.results === 'string' ? JSON.parse(r.results) : r.results })))
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router
