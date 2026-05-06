import { Router } from 'express'
import { query, getOne, getMany } from '../db/index.js'

const router = Router()

// GET /api/chats — list with filters
router.get('/', async (req, res) => {
  try {
    const { source, repo, search, starred, limit } = req.query
    let sql = `SELECT c.id, c.title, c.source, c.repo, c.starred, c.pinned,
               c.created_at, c.updated_at, c.external_id,
               COUNT(m.id)::int as message_count
               FROM chats c
               LEFT JOIN chat_messages m ON m.chat_id = c.id
               WHERE 1=1`
    const params = []
    let p = 1
    if (source)  { sql += ` AND c.source=$${p++}`;         params.push(source) }
    if (repo)    { sql += ` AND c.repo=$${p++}`;           params.push(repo) }
    if (starred === 'true') { sql += ` AND c.starred=true` }
    if (search)  {
      sql += ` AND (c.title ILIKE $${p} OR EXISTS(
        SELECT 1 FROM chat_messages cm WHERE cm.chat_id=c.id AND cm.content ILIKE $${p}
      ))`
      params.push('%' + search + '%'); p++
    }
    sql += ' GROUP BY c.id ORDER BY c.starred DESC, c.updated_at DESC'
    sql += ` LIMIT $${p++}`; params.push(parseInt(limit) || 500)
    res.json(await getMany(sql, params))
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/chats/:id — single chat with messages
router.get('/:id', async (req, res) => {
  try {
    const chat = await getOne('SELECT * FROM chats WHERE id=$1', [req.params.id])
    if (!chat) return res.status(404).json({ error: 'Chat not found' })
    const messages = await getMany(
      'SELECT * FROM chat_messages WHERE chat_id=$1 ORDER BY created_at ASC',
      [req.params.id]
    )
    res.json({ ...chat, messages })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/chats — create chat (with optional messages)
router.post('/', async (req, res) => {
  try {
    const { title, source, repo, messages, external_id } = req.body
    if (!title) return res.status(400).json({ error: 'title required' })

    const r = await query(
      `INSERT INTO chats (title, source, repo, external_id, starred, sort_order)
       VALUES ($1,$2,$3,$4,false,0) RETURNING *`,
      [title.slice(0,200), source||'vault', repo||null, external_id||null]
    )
    const chat = r.rows[0]

    if (messages?.length) {
      for (const msg of messages) {
        await query(
          `INSERT INTO chat_messages (chat_id, role, content, source, created_at)
           VALUES ($1,$2,$3,$4,$5)`,
          [chat.id, msg.role, msg.content, msg.source||msg.role, msg.created_at||new Date()]
        )
      }
      await query('UPDATE chats SET updated_at=NOW() WHERE id=$1', [chat.id])

      // Auto-extract concepts
      try {
        const { extractConcepts, extractHighlights } = await import('../services/conceptExtractor.js')
        const repos = await getMany('SELECT name FROM repos', [])
        const repoNames = repos.map(r => r.name)
        const concepts = extractConcepts(messages, title, chat.id, repoNames)
        for (const c of concepts) {
          await query(
            `INSERT INTO concepts (title,source_type,source_id,source_chat,projects,tags)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [c.title, 'chat', chat.id, title, JSON.stringify(c.projects), JSON.stringify(c.tags)]
          ).catch(() => {})
        }
        const highlights = extractHighlights(messages.map(m=>m.content).join(' '), repoNames)
        if (highlights.length) {
          await query('UPDATE chats SET highlights=$1 WHERE id=$2',
            [JSON.stringify(highlights), chat.id]).catch(() => {})
        }
      } catch(e) {}
    }

    res.status(201).json({ ...chat, messages: messages?.length || 0 })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// PATCH /api/chats/:id — update title, repo, starred, pinned
router.patch('/:id', async (req, res) => {
  try {
    const { title, repo, tags, pinned, starred } = req.body
    await query(
      `UPDATE chats SET
        title   = COALESCE($1, title),
        repo    = COALESCE($2, repo),
        tags    = COALESCE($3, tags),
        pinned  = COALESCE($4, pinned),
        starred = COALESCE($5, starred),
        updated_at = NOW()
       WHERE id=$6`,
      [title, repo, tags,
       pinned  !== undefined ? pinned  : null,
       starred !== undefined ? starred : null,
       req.params.id]
    )
    res.json({ ok: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// DELETE /api/chats/:id
router.delete('/:id', async (req, res) => {
  try {
    await query('DELETE FROM chats WHERE id=$1', [req.params.id])
    res.json({ deleted: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/chats/:id/messages — add a message
router.post('/:id/messages', async (req, res) => {
  try {
    const { role, content, source } = req.body
    if (!content) return res.status(400).json({ error: 'content required' })
    const r = await query(
      'INSERT INTO chat_messages (chat_id,role,content,source) VALUES ($1,$2,$3,$4) RETURNING *',
      [req.params.id, role||'user', content, source||role||'user']
    )
    await query('UPDATE chats SET updated_at=NOW() WHERE id=$1', [req.params.id])
    res.json(r.rows[0])
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/chats/:id/extract-to-notes
router.post('/:id/extract-to-notes', async (req, res) => {
  try {
    const chat = await getOne('SELECT * FROM chats WHERE id=$1', [req.params.id])
    if (!chat) return res.status(404).json({ error: 'Chat not found' })
    const messages = await getMany(
      'SELECT * FROM chat_messages WHERE chat_id=$1 ORDER BY created_at ASC', [req.params.id]
    )
    const fullText = messages.map(m => m.content).join('\n\n')
    const repo = chat.repo
    if (!repo) return res.status(400).json({ error: 'Chat has no repo — assign it first' })

    const DOC_PATTERNS = {
      'tech-brief':      [/stack|framework|node|react|postgres|express|vite/gi],
      'api-docs':        [/endpoint|route|GET |POST |PUT |DELETE |api\./gi],
      'db-schema':       [/table|column|CREATE TABLE|schema|database|migration/gi],
      'security-doc':    [/auth|jwt|bcrypt|security|encrypt|password/gi],
      'deployment-guide':[/deploy|server|pm2|nginx|docker|hosting/gi],
      'discussion-brief':[/purpose|objective|goal|problem|decided|decision/gi],
    }

    const created = [], updated = []
    const existing = {}
    const existingNotes = await getMany('SELECT type,content FROM notes WHERE repo=$1', [repo])
    existingNotes.forEach(n => { existing[n.type] = n.content })

    for (const [docType, patterns] of Object.entries(DOC_PATTERNS)) {
      const relevant = patterns.some(p => { p.lastIndex=0; return p.test(fullText) })
      if (!relevant) continue
      const sentences = fullText.split(/[.!?\n]/).filter(s => {
        return patterns.some(p => { p.lastIndex=0; return p.test(s) }) && s.trim().length > 20
      }).slice(0, 8).map(s => s.trim()).join('\n')
      if (!sentences) continue
      const attribution = `\n\n---\n*From: "${chat.title}" — ${new Date().toLocaleDateString()}*`
      if (!existing[docType]) {
        await query(
          'INSERT INTO notes (title,content,repo,type,tags) VALUES ($1,$2,$3,$4,$5)',
          [`${repo} — ${docType}`, sentences + attribution, repo, docType,
           JSON.stringify(['auto-extracted'])]
        )
        created.push(docType)
      } else if (!existing[docType].includes(sentences.slice(0,40))) {
        await query(
          'UPDATE notes SET content=content||$1,updated_at=NOW() WHERE repo=$2 AND type=$3',
          ['\n\n' + sentences + attribution, repo, docType]
        )
        updated.push(docType)
      }
    }
    res.json({ created, updated, message: `Created ${created.length}, updated ${updated.length} docs` })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router

// ── THE 12 CATEGORIES ─────────────────────────────────────────────────
const CATEGORIES = [
  { id: 'rules',        label: 'Rules & Decisions', icon: '📜', color: '#a855f7', desc: 'Standing rules, decisions made, policies' },
  { id: 'code',         label: 'Code & Implementation', icon: '💻', color: '#4f6ef7', desc: 'Code written, implementations, fixes' },
  { id: 'bugs',         label: 'Bugs & Errors', icon: '🐛', color: '#ef4444', desc: 'Bugs found, errors, debugging sessions' },
  { id: 'features',     label: 'Features & Requirements', icon: '✨', color: '#22c55e', desc: 'Feature requests, requirements, specs' },
  { id: 'architecture', label: 'Architecture & Design', icon: '🏗️', color: '#14b8a6', desc: 'System design, DB schema, API design' },
  { id: 'research',     label: 'Research & Learning', icon: '🔬', color: '#0ea5e9', desc: 'Research, comparisons, learning new tech' },
  { id: 'ideas',        label: 'Ideas & Concepts', icon: '💡', color: '#f59e0b', desc: 'Ideas, concepts, brainstorming' },
  { id: 'tasks',        label: 'Tasks & Planning', icon: '📋', color: '#8b5cf6', desc: 'To-dos, project planning, milestones' },
  { id: 'people',       label: 'People & Communication', icon: '👥', color: '#ec4899', desc: 'Team, clients, communication' },
  { id: 'finance',      label: 'Finance & Business', icon: '💰', color: '#84cc16', desc: 'Costs, pricing, business decisions' },
  { id: 'legal',        label: 'Legal & Compliance', icon: '⚖️', color: '#f97316', desc: 'Legal, compliance, terms, privacy' },
  { id: 'other',        label: 'Other', icon: '📁', color: '#7c8296', desc: 'Everything else' },
]

// GET /api/chats/categories — list all categories with counts
router.get('/categories/summary', async (req, res) => {
  try {
    const counts = await getMany(
      `SELECT category, COUNT(*)::int as count
       FROM chats GROUP BY category ORDER BY count DESC`
    )
    const uncategorized = await getOne(
      `SELECT COUNT(*)::int as count FROM chats WHERE category='uncategorized' OR category IS NULL`
    )
    res.json({
      categories: CATEGORIES,
      counts: counts,
      uncategorized: uncategorized?.count || 0
    })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/chats/:id/categorize — AI auto-categorize one chat
router.post('/:id/categorize', async (req, res) => {
  try {
    const chat = await getOne('SELECT * FROM chats WHERE id=$1', [req.params.id])
    if (!chat) return res.status(404).json({ error: 'Chat not found' })

    const messages = await getMany(
      'SELECT role, content FROM chat_messages WHERE chat_id=$1 ORDER BY created_at ASC LIMIT 30',
      [req.params.id]
    )

    if (!messages.length) {
      await query('UPDATE chats SET category=$1 WHERE id=$2', ['other', req.params.id])
      return res.json({ category: 'other', confidence: 0, key_points: [] })
    }

    // Build a summary of the chat for Claude to classify
    const snippet = messages.map(m =>
      `${m.role.toUpperCase()}: ${m.content.slice(0, 300)}`
    ).join('\n\n').slice(0, 3000)

    const categoryList = CATEGORIES.map(c => `${c.id}: ${c.label} — ${c.desc}`).join('\n')

    const systemPrompt = `You are a chat categorizer. Given a conversation snippet and a list of categories, 
return a JSON object with: category (one of the category IDs), confidence (0-1), and key_points (array of 3-5 short strings capturing the most important things from this chat).
Return ONLY valid JSON, no explanation, no markdown.`

    const userPrompt = `Chat title: "${chat.title || 'Untitled'}"

Categories:
${categoryList}

Chat snippet:
${snippet}

Return JSON: { "category": "id", "confidence": 0.9, "key_points": ["point 1", "point 2", "point 3"] }`

    // Call Claude
    const https = await import('https')
    const result = await new Promise((resolve, reject) => {
      const body = JSON.stringify({
        model: process.env.CLAUDE_MODEL || 'claude-haiku-4-5-20251001',
        max_tokens: 500,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
      const req2 = https.default.request({
        hostname: 'api.anthropic.com', path: '/v1/messages', method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY,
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
            const text = p.content[0].text.trim()
            const json = JSON.parse(text.replace(/```json\n?|\n?```/g, ''))
            resolve(json)
          } catch(e) { reject(e) }
        })
      })
      req2.on('error', reject)
      req2.write(body); req2.end()
    })

    const { category, confidence, key_points } = result
    const validCat = CATEGORIES.find(c => c.id === category)?.id || 'other'

    await query(
      'UPDATE chats SET category=$1, category_confidence=$2, key_points=$3 WHERE id=$4',
      [validCat, confidence || 0, JSON.stringify(key_points || []), req.params.id]
    )

    res.json({ category: validCat, confidence, key_points })
  } catch(err) {
    // Fallback: mark as other if AI fails
    await query('UPDATE chats SET category=$1 WHERE id=$2', ['other', req.params.id]).catch(()=>{})
    res.status(500).json({ error: err.message })
  }
})

// POST /api/chats/categorize-all — AI categorize ALL uncategorized chats
router.post('/categorize-all', async (req, res) => {
  try {
    const uncategorized = await getMany(
      `SELECT id FROM chats WHERE category='uncategorized' OR category IS NULL LIMIT 100`
    )

    res.json({ started: true, count: uncategorized.length })

    // Run async in background
    setImmediate(async () => {
      for (const chat of uncategorized) {
        try {
          // Reuse the single categorize logic
          const messages = await getMany(
            'SELECT role, content FROM chat_messages WHERE chat_id=$1 ORDER BY created_at ASC LIMIT 20',
            [chat.id]
          )
          if (!messages.length) {
            await query('UPDATE chats SET category=$1 WHERE id=$2', ['other', chat.id])
            continue
          }
          const snippet = messages.map(m => `${m.role}: ${m.content.slice(0,200)}`).join('\n').slice(0,2000)
          const categoryList = CATEGORIES.map(c => `${c.id}: ${c.label}`).join(', ')
          const https = await import('https')
          const body = JSON.stringify({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 200,
            system: 'Return ONLY a JSON object: {"category":"id","confidence":0.9,"key_points":["p1","p2"]}. No markdown.',
            messages: [{
              role: 'user',
              content: `Categories: ${categoryList}\n\nChat: ${snippet}\n\nClassify this chat.`
            }]
          })
          const result = await new Promise((resolve, reject) => {
            const r = https.default.request({
              hostname: 'api.anthropic.com', path: '/v1/messages', method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-api-key': process.env.ANTHROPIC_API_KEY,
                'anthropic-version': '2023-06-01',
                'Content-Length': Buffer.byteLength(body)
              }
            }, (res2) => {
              let data = ''
              res2.on('data', d => data += d)
              res2.on('end', () => {
                try {
                  const p = JSON.parse(data)
                  resolve(JSON.parse(p.content[0].text.replace(/```json\n?|\n?```/g,'')))
                } catch(e) { resolve({ category: 'other', confidence: 0, key_points: [] }) }
              })
            })
            r.on('error', () => resolve({ category: 'other', confidence: 0, key_points: [] }))
            r.write(body); r.end()
          })
          const validCat = CATEGORIES.find(c => c.id === result.category)?.id || 'other'
          await query(
            'UPDATE chats SET category=$1,category_confidence=$2,key_points=$3 WHERE id=$4',
            [validCat, result.confidence||0, JSON.stringify(result.key_points||[]), chat.id]
          )
          // Small delay to avoid rate limiting
          await new Promise(r => setTimeout(r, 300))
        } catch(e) {
          await query('UPDATE chats SET category=$1 WHERE id=$2', ['other', chat.id]).catch(()=>{})
        }
      }
    })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// PATCH /api/chats/:id/category — manually move a chat to a category
router.patch('/:id/category', async (req, res) => {
  try {
    const { category } = req.body
    const valid = CATEGORIES.find(c => c.id === String(category))
    if (!valid) return res.status(400).json({ error: 'Invalid category' })
    await query('UPDATE chats SET category=$1 WHERE id=$2', [category, req.params.id])
    res.json({ ok: true, category })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/chats/search/all — full text search across ALL chat content
router.get('/search/all', async (req, res) => {
  try {
    const { q, category, source, limit } = req.query
    if (!q || String(q).trim().length < 2) return res.status(400).json({ error: 'Query too short' })

    const search = '%' + String(q).trim() + '%'
    let sql = `
      SELECT DISTINCT c.id, c.title, c.source, c.repo, c.category,
             c.starred, c.created_at, c.updated_at, c.key_points,
             COUNT(m.id)::int as message_count,
             (SELECT LEFT(content, 300) FROM chat_messages
              WHERE chat_id=c.id AND content ILIKE $1
              ORDER BY created_at ASC LIMIT 1) as matching_snippet
      FROM chats c
      LEFT JOIN chat_messages m ON m.chat_id = c.id
      WHERE (c.title ILIKE $1 OR EXISTS(
        SELECT 1 FROM chat_messages cm WHERE cm.chat_id=c.id AND cm.content ILIKE $1
      ))`
    const params = [search]
    let p = 2
    // search params

    if (category && category !== 'all') {
      sql += ` AND c.category=$${p++}`
      params.push(String(category))
    }
    if (source && source !== 'all') {
      sql += ` AND c.source=$${p++}`
      params.push(String(source))
    }

    sql += ` GROUP BY c.id ORDER BY c.updated_at DESC LIMIT $${p++}`
    params.push(parseInt(String(limit)) || 100)

    const results = await getMany(sql, params)
    res.json({ query: q, count: results.length, results })
  } catch(err) { res.status(500).json({ error: err.message }) }
})
