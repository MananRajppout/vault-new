// vault-skills — skill catalog browser (awesome-claude-code style)
import { Router } from 'express'
import { query, getMany, getOne } from '../db/index.js'

const router = Router()

// Seed data — pre-loaded skills from awesome-claude-code + your POM programs
const DEFAULT_SKILLS = [
  { title: 'Code Review (get-code-review)', category: 'review', description: '3 parallel agents review a diff for security, quality, and architecture simultaneously.', prompt: '/review — runs after every push automatically', source: 'POM Vault Plugin', tags: ['review','agents','parallel'] },
  { title: 'Session Memory (claude-mem)', category: 'memory', description: 'Automatically captures decisions and rules from every chat. Injects them into next session.', prompt: 'End of session: capture. Start of session: inject context.', source: 'POM Vault Plugin', tags: ['memory','session','context'] },
  { title: 'Role Switching (gstack)', category: 'roles', description: 'Auto-detects context and switches Claude to CEO/Engineer/Designer/QA/Security mode.', prompt: 'Detected automatically from message content. Shows badge in chat.', source: 'POM Vault Plugin', tags: ['roles','gstack','context'] },
  { title: 'Prompt Compression (caveman)', category: 'efficiency', description: 'Strips filler words before sending to AI. Saves 40-60% tokens with same quality.', prompt: 'Applied automatically to every message.', source: 'POM Vault Plugin', tags: ['tokens','efficiency','compress'] },
  { title: 'Brainstorm→Plan→Implement', category: 'workflow', description: 'Three-stage workflow. AI brainstorms, you choose, AI plans, you approve, AI implements.', prompt: 'Go to Studio → Workflow tab. Enter goal. Follow the 3 stages.', source: 'POM Vault Plugin', tags: ['workflow','planning','agentic'] },
  { title: 'Agent Org Chart (Paperclip)', category: 'agents', description: 'Define named agents with roles, budgets, and task queues. CEO→Dev→QA hierarchy.', prompt: 'Go to Agents page. Create agents. Assign tasks. Monitor budget.', source: 'POM Vault Plugin', tags: ['agents','paperclip','orchestration'] },
  { title: 'Contradiction Detection (Obsidian)', category: 'knowledge', description: 'When you add a rule or knowledge nugget, auto-checks for conflicts with existing rules.', prompt: 'Runs automatically on every new rule/nugget. Shows warning if conflict found.', source: 'POM Vault Plugin', tags: ['knowledge','obsidian','rules'] },
  { title: 'Codebase Graph (Graphify)', category: 'graph', description: 'Scans all files in a repo, maps relationships, shows interactive visual graph. Generates CLAUDE.md.', prompt: 'In any repo → click Graph tab. Click Scan. Explore connections.', source: 'POM Vault Plugin', tags: ['graph','graphify','codebase'] },
  { title: 'Shared Agent Memory (byterover)', category: 'memory', description: 'Agents share a persistent memory pool. What Agent A learns, Agent B knows.', prompt: 'Memory page — add memories manually or agents write automatically.', source: 'POM Vault Plugin', tags: ['memory','agents','shared'] },
  { title: 'Parallel Background Tasks (Codex)', category: 'agents', description: 'Queue multiple AI tasks at once. All run simultaneously. Check results when done.', prompt: 'Studio → Tasks tab. Queue multiple. All run in parallel.', source: 'POM Vault Plugin', tags: ['parallel','background','codex'] },
]

// GET /api/skills — list all skills
router.get('/', async (req, res) => {
  try {
    const { category, search } = req.query
    let sql = 'SELECT * FROM skills WHERE 1=1'
    const params = []
    let p = 1
    if (category) { sql += ` AND category=$${p++}`; params.push(category) }
    if (search)   { sql += ` AND (title ILIKE $${p} OR description ILIKE $${p})`; params.push('%'+search+'%'); p++ }
    sql += ' ORDER BY category, title'
    res.json(await getMany(sql, params))
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/skills/categories
router.get('/categories', async (req, res) => {
  try {
    const rows = await getMany('SELECT DISTINCT category, COUNT(*)::int as count FROM skills GROUP BY category ORDER BY count DESC', [])
    res.json(rows)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/skills — add a skill
router.post('/', async (req, res) => {
  try {
    const { title, category, description, prompt, source, tags } = req.body
    if (!title) return res.status(400).json({ error: 'title required' })
    const r = await query(
      'INSERT INTO skills (title,category,description,prompt,source,tags) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [title, category||'general', description||'', prompt||'', source||'manual', JSON.stringify(tags||[])]
    )
    res.json(r.rows[0])
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/skills/seed — seed default skills
router.post('/seed', async (req, res) => {
  try {
    let added = 0
    for (const skill of DEFAULT_SKILLS) {
      await query(
        `INSERT INTO skills (title,category,description,prompt,source,tags)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (title) DO NOTHING`,
        [skill.title, skill.category, skill.description, skill.prompt, skill.source, JSON.stringify(skill.tags)]
      ).catch(()=>{})
      added++
    }
    res.json({ seeded: added })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// DELETE /api/skills/:id
router.delete('/:id', async (req, res) => {
  try {
    await query('DELETE FROM skills WHERE id=$1', [req.params.id])
    res.json({ deleted: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router
