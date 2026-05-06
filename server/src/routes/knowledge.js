import { Router } from 'express'
import { query, getOne, getMany } from '../db/index.js'

const router = Router()

const CATEGORIES = {
  rules:        { label: 'Rules & Decisions',       keywords: ['rule','decision','policy','must','never','always','requirement','locked','constraint'] },
  architecture: { label: 'Architecture',            keywords: ['architecture','stack','design','system','flow','structure','pattern','service'] },
  features:     { label: 'Features & Requirements', keywords: ['feature','requirement','user story','should','need to','want to','build','implement'] },
  bugs:         { label: 'Bugs & Fixes',            keywords: ['bug','fix','error','issue','problem','broken','crash','fail','exception','TypeError'] },
  api:          { label: 'API & Integrations',      keywords: ['api','endpoint','route','GET','POST','PUT','DELETE','webhook','fetch','REST'] },
  database:     { label: 'Database & Schema',       keywords: ['database','table','column','schema','migration','query','SQL','postgres','index'] },
  security:     { label: 'Security',                keywords: ['auth','jwt','bcrypt','password','encrypt','token','session','oauth','security'] },
  deployment:   { label: 'Deployment & DevOps',     keywords: ['deploy','server','pm2','nginx','docker','env','production','VPS','ssh'] },
  ai:           { label: 'AI & Models',             keywords: ['claude','gpt','gemini','llm','prompt','model','ai','anthropic','openai','context'] },
  ui:           { label: 'UI & Design',             keywords: ['css','component','design','layout','color','style','responsive','mobile','react'] },
  business:     { label: 'Business & Strategy',     keywords: ['goal','strategy','client','revenue','market','plan','priority','roadmap','vision'] },
  research:     { label: 'Research & Learning',     keywords: ['research','experiment','test','compare','benchmark','finding','discover','learn'] },
}

function categorize(text) {
  const lower = (text || '').toLowerCase()
  const scores = {}
  for (const [cat, def] of Object.entries(CATEGORIES)) {
    scores[cat] = def.keywords.filter(k => lower.includes(k.toLowerCase())).length
  }
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1])
  return sorted[0][1] > 0 ? sorted[0][0] : 'research'
}

function extractNuggets(messages, chatTitle) {
  const nuggets = []
  for (const msg of messages) {
    const content = msg.content || ''
    if (content.length < 30) continue
    const sentences = content.split(/[.!?\n]/).filter(s => s.trim().length > 40)
    for (const sentence of sentences) {
      const s = sentence.trim()
      const isRule     = /rule|must|never|always|don't|do not|required|mandatory/i.test(s)
      const isDecision = /decided|agreed|locked|final|confirmed|we will|we won't/i.test(s)
      const isTech     = /use|using|built with|stack|framework|postgres|react|node|express/i.test(s)
      const isBug      = /bug|fix|error|issue|problem|broken|TypeError/i.test(s)
      const isFeature  = /feature|implement|add|create|build|need to|should/i.test(s)
      if (isRule || isDecision || isTech || isBug || isFeature) {
        nuggets.push({
          text: s.slice(0, 500),
          category: categorize(s),
          source: msg.role === 'user' ? 'user' : 'claude',
          importance: (isRule || isDecision) ? 'high' : 'normal',
          chat_title: chatTitle
        })
      }
      if (nuggets.length >= 50) break
    }
    if (nuggets.length >= 50) break
  }
  return nuggets
}

// GET /api/knowledge/categories
router.get('/categories', async (req, res) => {
  try {
    const rows = await getMany('SELECT category, COUNT(*)::int as count FROM knowledge_nuggets GROUP BY category', [])
    const result = {}
    for (const [cat, def] of Object.entries(CATEGORIES)) {
      const row = rows.find(r => r.category === cat)
      result[cat] = { ...def, count: row?.count || 0 }
    }
    res.json(result)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/knowledge/nuggets
router.get('/nuggets', async (req, res) => {
  try {
    const { category, search, importance, limit = 100 } = req.query
    let sql = 'SELECT * FROM knowledge_nuggets WHERE 1=1'
    const params = []
    let p = 1
    if (category)   { sql += ` AND category=$${p++}`;   params.push(category) }
    if (importance) { sql += ` AND importance=$${p++}`; params.push(importance) }
    if (search)     { sql += ` AND (text ILIKE $${p} OR chat_title ILIKE $${p})`; params.push('%' + search + '%'); p++ }
    sql += ` ORDER BY importance DESC, created_at DESC LIMIT $${p++}`
    params.push(parseInt(limit))
    res.json(await getMany(sql, params))
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/knowledge/process-chat/:chatId
router.post('/process-chat/:chatId', async (req, res) => {
  try {
    const chat = await getOne('SELECT * FROM chats WHERE id=$1', [req.params.chatId])
    if (!chat) return res.status(404).json({ error: 'Chat not found' })
    const messages = await getMany('SELECT role, content FROM chat_messages WHERE chat_id=$1 ORDER BY created_at ASC', [req.params.chatId])
    await query('DELETE FROM knowledge_nuggets WHERE chat_id=$1', [req.params.chatId])
    const nuggets = extractNuggets(messages, chat.title)
    let saved = 0
    for (const n of nuggets) {
      await query(
        'INSERT INTO knowledge_nuggets (chat_id,chat_title,category,text,source,importance) VALUES ($1,$2,$3,$4,$5,$6)',
        [req.params.chatId, chat.title, n.category, n.text, n.source, n.importance]
      )
      saved++
    }
    res.json({ saved })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/knowledge/process-all
router.post('/process-all', async (req, res) => {
  try {
    const chats = await getMany('SELECT id, title FROM chats ORDER BY updated_at DESC', [])
    res.json({ started: true, total: chats.length });
    (async () => {
      for (const chat of chats) {
        try {
          const messages = await getMany('SELECT role, content FROM chat_messages WHERE chat_id=$1 ORDER BY created_at ASC', [chat.id])
          await query('DELETE FROM knowledge_nuggets WHERE chat_id=$1', [chat.id])
          const nuggets = extractNuggets(messages, chat.title)
          for (const n of nuggets) {
            await query(
              'INSERT INTO knowledge_nuggets (chat_id,chat_title,category,text,source,importance) VALUES ($1,$2,$3,$4,$5,$6)',
              [chat.id, chat.title, n.category, n.text, n.source, n.importance]
            ).catch(() => {})
          }
        } catch(e) {}
      }
    })()
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/knowledge/search
router.get('/search', async (req, res) => {
  try {
    const { q, category } = req.query
    if (!q) return res.json({ nuggets: [], chats: [], messages: [] })
    const term = '%' + q + '%'
    let nuggetSql = 'SELECT * FROM knowledge_nuggets WHERE text ILIKE $1'
    const nuggetParams = [term]
    if (category) { nuggetSql += ' AND category=$2'; nuggetParams.push(category) }
    nuggetSql += ' ORDER BY importance DESC LIMIT 30'
    const nuggets = await getMany(nuggetSql, nuggetParams)
    const chats = await getMany(
      `SELECT id,title,source,updated_at,(SELECT COUNT(*)::int FROM chat_messages WHERE chat_id=c.id) as msg_count
       FROM chats c WHERE title ILIKE $1 ORDER BY updated_at DESC LIMIT 20`, [term])
    const messages = await getMany(
      `SELECT cm.content,cm.role,c.id as chat_id,c.title as chat_title,cm.created_at
       FROM chat_messages cm JOIN chats c ON c.id=cm.chat_id
       WHERE cm.content ILIKE $1 ORDER BY cm.created_at DESC LIMIT 20`, [term])
    res.json({ nuggets, chats, messages })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/knowledge/context
router.get('/context', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 5
    const nuggets = await getMany(
      'SELECT category,text,importance,chat_title FROM knowledge_nuggets ORDER BY importance DESC, created_at DESC LIMIT $1',
      [limit * 12]
    )
    const grouped = {}
    for (const n of nuggets) {
      if (!grouped[n.category]) grouped[n.category] = []
      if (grouped[n.category].length < limit) grouped[n.category].push(n)
    }
    let context = '## POM Knowledge Base — Persistent Context\n\n'
    for (const [cat, items] of Object.entries(grouped)) {
      if (!items.length) continue
      const def = CATEGORIES[cat]
      context += `### ${def?.label || cat}\n`
      items.forEach(n => { context += `- ${n.text}\n` })
      context += '\n'
    }
    res.json({ context, grouped, total: nuggets.length })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// PATCH /api/knowledge/nuggets/:id
router.patch('/nuggets/:id', async (req, res) => {
  try {
    const { text, category, importance } = req.body
    await query(
      'UPDATE knowledge_nuggets SET text=COALESCE($1,text),category=COALESCE($2,category),importance=COALESCE($3,importance),updated_at=NOW() WHERE id=$4',
      [text, category, importance, req.params.id]
    )
    res.json({ ok: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// DELETE /api/knowledge/nuggets/:id
router.delete('/nuggets/:id', async (req, res) => {
  try {
    await query('DELETE FROM knowledge_nuggets WHERE id=$1', [req.params.id])
    res.json({ deleted: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/knowledge/nuggets
router.post('/nuggets', async (req, res) => {
  try {
    const { text, category, importance } = req.body
    if (!text || !category) return res.status(400).json({ error: 'text and category required' })
    const r = await query(
      "INSERT INTO knowledge_nuggets (text,category,importance,source,chat_title) VALUES ($1,$2,$3,'manual','Manual Entry') RETURNING *",
      [text, category, importance || 'normal']
    )
    res.json(r.rows[0])
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router
