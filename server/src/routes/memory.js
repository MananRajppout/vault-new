// vault-memory — shared agent memory pool (byterover style)
import { Router } from 'express'
import { query, getMany, getOne } from '../db/index.js'

const router = Router()

// GET /api/memory — list all memories (filtered)
router.get('/', async (req, res) => {
  try {
    const { agent, tag, search, limit = 50 } = req.query
    let sql = 'SELECT * FROM agent_memory WHERE 1=1'
    const params = []
    let p = 1
    if (agent)  { sql += ` AND (agent=$${p++} OR agent='shared')`; params.push(agent) }
    if (tag)    { sql += ` AND tags @> $${p++}::jsonb`; params.push(JSON.stringify([tag])) }
    if (search) { sql += ` AND (key ILIKE $${p} OR value ILIKE $${p})`; params.push('%'+search+'%'); p++ }
    sql += ` ORDER BY importance DESC, updated_at DESC LIMIT $${p++}`
    params.push(parseInt(limit))
    res.json(await getMany(sql, params))
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/memory — store a memory
router.post('/', async (req, res) => {
  try {
    const { key, value, agent, importance, tags } = req.body
    if (!key || !value) return res.status(400).json({ error: 'key and value required' })
    const r = await query(
      `INSERT INTO agent_memory (key, value, agent, importance, tags)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (key, agent) DO UPDATE
       SET value=$2, importance=$4, tags=$5, updated_at=NOW(), access_count=agent_memory.access_count+1
       RETURNING *`,
      [key, value, agent || 'shared', importance || 'normal', JSON.stringify(tags || [])]
    )
    res.json(r.rows[0])
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/memory/context/:agent — build context string for an agent
router.get('/context/:agent', async (req, res) => {
  try {
    const { agent } = req.params
    const memories = await getMany(
      `SELECT key, value, importance FROM agent_memory
       WHERE agent=$1 OR agent='shared'
       ORDER BY importance DESC, access_count DESC, updated_at DESC
       LIMIT 20`,
      [agent]
    )
    if (!memories.length) return res.json({ context: '', memories: [] })

    let context = '## Agent Memory\n\n'
    const high   = memories.filter(m => m.importance === 'high')
    const normal = memories.filter(m => m.importance !== 'high')

    if (high.length) {
      context += '### Critical (always remember)\n'
      high.forEach(m => { context += `- **${m.key}**: ${m.value}\n` })
      context += '\n'
    }
    if (normal.length) {
      context += '### Context\n'
      normal.forEach(m => { context += `- ${m.key}: ${m.value}\n` })
    }

    // Update access count
    const ids = memories.map(m => m.id).filter(Boolean)
    if (ids.length) {
      await query(
        `UPDATE agent_memory SET access_count=access_count+1 WHERE id=ANY($1)`,
        [ids]
      ).catch(() => {})
    }

    res.json({ context, memories })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// DELETE /api/memory/:id
router.delete('/:id', async (req, res) => {
  try {
    await query('DELETE FROM agent_memory WHERE id=$1', [req.params.id])
    res.json({ deleted: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// PATCH /api/memory/:id
router.patch('/:id', async (req, res) => {
  try {
    const { value, importance } = req.body
    await query(
      'UPDATE agent_memory SET value=COALESCE($1,value), importance=COALESCE($2,importance), updated_at=NOW() WHERE id=$3',
      [value, importance, req.params.id]
    )
    res.json({ ok: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router
