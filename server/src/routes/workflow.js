import { callAI } from '../services/llm.js'
import { Router } from 'express'
import { query, getMany, getOne } from '../db/index.js'
import https from 'https'

const router = Router()

// POST /api/workflow — create new workflow
router.post('/', async (req, res) => {
  try {
    const { goal, repo, context } = req.body
    if (!goal) return res.status(400).json({ error: 'goal required' })
    const r = await query(
      `INSERT INTO workflows (goal, repo, context, stage, status)
       VALUES ($1,$2,$3,'brainstorm','active') RETURNING *`,
      [goal, repo || null, context || null]
    )
    res.json(r.rows[0])
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/workflow — list all workflows
router.get('/', async (req, res) => {
  try {
    res.json(await getMany('SELECT * FROM workflows ORDER BY created_at DESC LIMIT 50', []))
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/workflow/:id
router.get('/:id', async (req, res) => {
  try {
    const w = await getOne('SELECT * FROM workflows WHERE id=$1', [req.params.id])
    if (!w) return res.status(404).json({ error: 'Workflow not found' })
    res.json(w)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/workflow/:id/brainstorm — Stage 1: generate 3 approaches
router.post('/:id/brainstorm', async (req, res) => {
  try {
    const w = await getOne('SELECT * FROM workflows WHERE id=$1', [req.params.id])
    if (!w) return res.status(404).json({ error: 'Not found' })

    const system = `You are a senior software architect. Given a goal, generate exactly 3 distinct implementation approaches.
For each approach provide:
- Name (2-4 words)
- Description (2-3 sentences)
- Pros (3 bullet points)
- Cons (2 bullet points)
- Complexity: Simple / Medium / Complex
Format as JSON array with keys: name, description, pros, cons, complexity`

    const text = await callAI([{
      role: 'user',
      content: `Goal: ${w.goal}\nRepo context: ${w.repo || 'general'}\nAdditional context: ${w.context || 'none'}\n\nGenerate 3 approaches.`
    }], system)

    // Parse JSON from response
    let approaches = []
    try {
      const match = text.match(/\[.*\]/s)
      if (match) approaches = JSON.parse(match[0])
      else approaches = [{ name: 'Approach', description: text, pros: [], cons: [], complexity: 'Medium' }]
    } catch(e) {
      approaches = [{ name: 'AI Response', description: text, pros: [], cons: [], complexity: 'Unknown' }]
    }

    await query(
      'UPDATE workflows SET brainstorm=$1, stage=$2, updated_at=NOW() WHERE id=$3',
      [JSON.stringify(approaches), 'brainstorm_done', req.params.id]
    )
    res.json({ approaches })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/workflow/:id/plan — Stage 2: build detailed plan from chosen approach
router.post('/:id/plan', async (req, res) => {
  try {
    const { chosen_approach } = req.body
    if (!chosen_approach) return res.status(400).json({ error: 'chosen_approach required' })
    const w = await getOne('SELECT * FROM workflows WHERE id=$1', [req.params.id])
    if (!w) return res.status(404).json({ error: 'Not found' })

    const system = `You are a senior software engineer writing a technical implementation plan.
Create a detailed, step-by-step plan with:
1. Files to create/modify (exact paths)
2. Database changes needed (tables, columns)
3. API routes to add/modify
4. Frontend changes
5. Step-by-step implementation order
6. Estimated complexity per step (Simple/Medium/Complex)
Be specific. Use the actual file structure of the project.`

    const text = await callAI([{
      role: 'user',
      content: `Goal: ${w.goal}\nChosen approach: ${chosen_approach}\nRepo: ${w.repo || 'general'}\nWrite the implementation plan.`
    }], system)

    await query(
      'UPDATE workflows SET chosen_approach=$1, plan=$2, stage=$3, updated_at=NOW() WHERE id=$4',
      [chosen_approach, text, 'plan_done', req.params.id]
    )
    res.json({ plan: text })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/workflow/:id/implement — Stage 3: implement (only after plan approved)
router.post('/:id/implement', async (req, res) => {
  try {
    const w = await getOne('SELECT * FROM workflows WHERE id=$1', [req.params.id])
    if (!w) return res.status(404).json({ error: 'Not found' })
    if (w.stage !== 'plan_approved') return res.status(400).json({ error: 'Plan must be approved before implementing. Use PATCH /:id/approve-plan first.' })

    const system = `You are a senior software engineer implementing code.
Based on the approved plan, write the actual implementation code.
For each file: show the full file path, then the complete code.
Use the existing code patterns and conventions.
Include all imports, error handling, and comments.`

    const text = await callAI([{
      role: 'user',
      content: `Goal: ${w.goal}\nApproved plan:\n${w.plan}\n\nWrite the implementation code.`
    }], system)

    await query(
      'UPDATE workflows SET implementation=$1, stage=$2, status=$3, completed_at=NOW() WHERE id=$4',
      [text, 'implemented', 'complete', req.params.id]
    )
    res.json({ implementation: text })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// PATCH /api/workflow/:id/approve-plan — approve the plan before implementation
router.patch('/:id/approve-plan', async (req, res) => {
  try {
    await query(
      "UPDATE workflows SET stage='plan_approved', updated_at=NOW() WHERE id=$1",
      [req.params.id]
    )
    res.json({ ok: true, message: 'Plan approved — you can now run /implement' })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// DELETE /api/workflow/:id
router.delete('/:id', async (req, res) => {
  try {
    await query('DELETE FROM workflows WHERE id=$1', [req.params.id])
    res.json({ deleted: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router
