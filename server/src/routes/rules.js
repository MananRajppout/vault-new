import { Router } from 'express'
import { query, getOne, getMany } from '../db/index.js'
import https from 'https'

const router = Router()

// ── DB: rules table created in migration ─────────────────────────────

// GET /api/rules — list all rules
router.get('/', async (req, res) => {
  try {
    const rules = await getMany(
      'SELECT * FROM rules WHERE owner_id=$1 ORDER BY priority ASC, created_at ASC',
      [req.user.id]
    )
    res.json(rules)
  } catch(e) { res.status(500).json({ error: e.message }) }
})

// POST /api/rules — create a rule
router.post('/', async (req, res) => {
  try {
    const { title, content, scope, priority, always_inject } = req.body
    if (!title || !content) return res.status(400).json({ error: 'title and content required' })
    const r = await query(
      `INSERT INTO rules (owner_id, title, content, scope, priority, always_inject)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.user.id, title, content, scope||'global', priority||50, always_inject !== false]
    )
    res.status(201).json(r.rows[0])
  } catch(e) { res.status(500).json({ error: e.message }) }
})

// PATCH /api/rules/:id
router.patch('/:id', async (req, res) => {
  try {
    const { title, content, scope, priority, always_inject, active } = req.body
    await query(
      `UPDATE rules SET
        title=COALESCE($1,title), content=COALESCE($2,content),
        scope=COALESCE($3,scope), priority=COALESCE($4,priority),
        always_inject=COALESCE($5,always_inject), active=COALESCE($6,active),
        updated_at=NOW()
       WHERE id=$7 AND owner_id=$8`,
      [title, content, scope, priority,
       always_inject !== undefined ? always_inject : null,
       active !== undefined ? active : null,
       req.params.id, req.user.id]
    )
    res.json({ ok: true })
  } catch(e) { res.status(500).json({ error: e.message }) }
})

// DELETE /api/rules/:id
router.delete('/:id', async (req, res) => {
  try {
    await query('DELETE FROM rules WHERE id=$1 AND owner_id=$2', [req.params.id, req.user.id])
    res.json({ deleted: true })
  } catch(e) { res.status(500).json({ error: e.message }) }
})

// GET /api/rules/system-prompt — build the full injected system prompt
// This is what gets prepended to EVERY Claude call
router.get('/system-prompt', async (req, res) => {
  try {
    const { repo, context } = req.query
    const rules = await getMany(
      `SELECT title, content, scope FROM rules
       WHERE owner_id=$1 AND active=true AND always_inject=true
       AND (scope='global' OR scope=$2)
       ORDER BY priority ASC`,
      [req.user.id, repo || 'global']
    )

    // Context snapshot for this repo
    let repoContext = ''
    if (repo) {
      const commits = await getMany(
        'SELECT message, author, created_at FROM commits WHERE repo=$1 ORDER BY created_at DESC LIMIT 5',
        [repo]
      )
      const tasks = await getMany(
        `SELECT instruction, status FROM bg_tasks WHERE repo=$1 AND status!='completed' LIMIT 5`,
        [repo]
      ).catch(() => [])
      repoContext = `\n\n## Current Repo: ${repo}\nLast commits:\n` +
        commits.map(c => `- ${c.message} (${c.author})`).join('\n') +
        (tasks.length ? `\n\nOpen tasks:\n${tasks.map(t => `- [${t.status}] ${t.instruction.slice(0,80)}`).join('\n')}` : '')
    }

    const prompt = rules.length
      ? `# YOUR STANDING RULES (always follow these)\n\n` +
        rules.map((r, i) => `## Rule ${i+1}: ${r.title}\n${r.content}`).join('\n\n') +
        repoContext
      : repoContext || ''

    res.json({
      system_prompt: prompt,
      rule_count: rules.length,
      has_repo_context: !!repoContext
    })
  } catch(e) { res.status(500).json({ error: e.message }) }
})

// POST /api/rules/chat-with-rules — Claude call with rules auto-injected
router.post('/chat-with-rules', async (req, res) => {
  try {
    const { messages, repo, extra_context } = req.body
    if (!messages?.length) return res.status(400).json({ error: 'messages required' })

    const apiKey = process.env.ANTHROPIC_API_KEY
    if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set' })

    // Build system prompt with rules
    const rulesR = await getMany(
      `SELECT title, content FROM rules
       WHERE owner_id=$1 AND active=true AND always_inject=true
       AND (scope='global' OR scope=$2)
       ORDER BY priority ASC`,
      [req.user.id, repo || 'global']
    )

    // Context snapshot
    let contextSnap = ''
    if (repo) {
      const commits = await getMany(
        'SELECT message, author FROM commits WHERE repo=$1 ORDER BY created_at DESC LIMIT 5',
        [repo]
      )
      contextSnap = `\n\n## Project: ${repo}\nRecent commits: ${commits.map(c => c.message).join(', ')}`
    }

    const systemPrompt = [
      rulesR.length
        ? '# STANDING RULES — Always follow:\n\n' +
          rulesR.map((r, i) => `${i+1}. ${r.title}: ${r.content}`).join('\n')
        : '',
      contextSnap,
      extra_context || ''
    ].filter(Boolean).join('\n\n')

    const body = JSON.stringify({
      model: process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514',
      max_tokens: 4096,
      system: systemPrompt || 'You are a helpful AI assistant.',
      messages
    })

    const response = await new Promise((resolve, reject) => {
      const req2 = https.request({
        hostname: 'api.anthropic.com', path: '/v1/messages', method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'Content-Length': Buffer.byteLength(body)
        }
      }, r => {
        let data = ''
        r.on('data', d => data += d)
        r.on('end', () => {
          try {
            const p = JSON.parse(data)
            if (p.error) return reject(new Error(p.error.message))
            resolve(p)
          } catch(e) { reject(e) }
        })
      })
      req2.on('error', reject)
      req2.write(body); req2.end()
    })

    const parsed = response
    res.json({
      reply: parsed.content[0].text,
      model: parsed.model,
      rules_injected: rulesR.length,
      system_prompt_preview: systemPrompt.slice(0, 200) + '...'
    })
  } catch(e) { res.status(500).json({ error: e.message }) }
})

export default router
