import { callAI } from '../services/llm.js'
import { Router } from 'express'
import { query, getMany, getOne } from '../db/index.js'
import https from 'https'

const router = Router()

// GET /api/agents — list all agents
router.get('/', async (req, res) => {
  try {
    const agents = await getMany('SELECT * FROM agents ORDER BY role, name', [])
    // Add current month token usage
    for (const agent of agents) {
      const usage = await getOne(
        `SELECT COALESCE(SUM(tokens_used),0)::int as tokens
         FROM agent_tasks
         WHERE agent_id=$1
         AND created_at >= date_trunc('month', NOW())`,
        [agent.id]
      ).catch(() => ({ tokens: 0 }))
      agent.tokens_this_month = usage?.tokens || 0
      agent.budget_remaining  = agent.monthly_token_budget
        ? Math.max(0, agent.monthly_token_budget - agent.tokens_this_month)
        : null
    }
    res.json(agents)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/agents — create agent
router.post('/', async (req, res) => {
  try {
    const { name, role, system_prompt, monthly_token_budget, parent_id, repos } = req.body
    if (!name || !role) return res.status(400).json({ error: 'name and role required' })
    const r = await query(
      `INSERT INTO agents (name, role, system_prompt, monthly_token_budget, parent_id, repos, status)
       VALUES ($1,$2,$3,$4,$5,$6,'active') RETURNING *`,
      [name, role, system_prompt || `You are ${name}, a ${role} agent in the POM Vault system.`,
       monthly_token_budget || null, parent_id || null, JSON.stringify(repos || [])]
    )
    await query("INSERT INTO audit_log (event,detail) VALUES ('AGENT_CREATED',$1)", [`Agent "${name}" (${role}) created`]).catch(()=>{})
    res.json(r.rows[0])
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// PATCH /api/agents/:id
router.patch('/:id', async (req, res) => {
  try {
    const { name, system_prompt, monthly_token_budget, status } = req.body
    await query(
      `UPDATE agents SET
        name=COALESCE($1,name), system_prompt=COALESCE($2,system_prompt),
        monthly_token_budget=COALESCE($3,monthly_token_budget),
        status=COALESCE($4,status), updated_at=NOW()
       WHERE id=$5`,
      [name, system_prompt, monthly_token_budget, status, req.params.id]
    )
    res.json({ ok: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// DELETE /api/agents/:id
router.delete('/:id', async (req, res) => {
  try {
    await query('DELETE FROM agents WHERE id=$1', [req.params.id])
    res.json({ deleted: true })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// POST /api/agents/:id/assign — assign task to agent
router.post('/:id/assign', async (req, res) => {
  try {
    const { instruction, repo, priority } = req.body
    if (!instruction) return res.status(400).json({ error: 'instruction required' })
    const agent = await getOne('SELECT * FROM agents WHERE id=$1', [req.params.id])
    if (!agent) return res.status(404).json({ error: 'Agent not found' })
    if (agent.status !== 'active') return res.status(400).json({ error: `Agent is ${agent.status}` })

    // Check budget
    if (agent.monthly_token_budget) {
      const usage = await getOne(
        `SELECT COALESCE(SUM(tokens_used),0)::int as tokens FROM agent_tasks
         WHERE agent_id=$1 AND created_at >= date_trunc('month', NOW())`,
        [req.params.id]
      ).catch(() => ({ tokens: 0 }))
      const used = usage?.tokens || 0
      if (used >= agent.monthly_token_budget) {
        return res.status(429).json({
          error: `Agent "${agent.name}" has exceeded monthly budget of ${agent.monthly_token_budget} tokens`,
          used, budget: agent.monthly_token_budget
        })
      }
    }

    const r = await query(
      `INSERT INTO agent_tasks (agent_id, instruction, repo, priority, status)
       VALUES ($1,$2,$3,$4,'pending') RETURNING *`,
      [req.params.id, instruction, repo || null, priority || 'normal']
    )
    const task = r.rows[0]

    // Run async
    runAgentTask(agent, task).catch(err => {
      query('UPDATE agent_tasks SET status=$1,error=$2,completed_at=NOW() WHERE id=$3',
        ['failed', err.message, task.id]).catch(()=>{})
    })

    res.json({ task_id: task.id, agent: agent.name, status: 'queued' })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

async function runAgentTask(agent, task) {
  await query("UPDATE agent_tasks SET status='running', started_at=NOW() WHERE id=$1", [task.id])
  const result = await callAI(
    [{ role: 'user', content: task.instruction }],
    agent.system_prompt
  )
  const tokens = Math.floor(result.length / 4)
  await query(
    'UPDATE agent_tasks SET status=$1, result=$2, tokens_used=$3, completed_at=NOW() WHERE id=$4',
    ['completed', result, tokens, task.id]
  )
}

// GET /api/agents/:id/tasks — get agent task history
router.get('/:id/tasks', async (req, res) => {
  try {
    const tasks = await getMany(
      'SELECT * FROM agent_tasks WHERE agent_id=$1 ORDER BY created_at DESC LIMIT 30',
      [req.params.id]
    )
    res.json(tasks)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/agents/tasks/pending — all pending tasks awaiting approval
router.get('/tasks/pending', async (req, res) => {
  try {
    const tasks = await getMany(
      `SELECT at.*, a.name as agent_name, a.role as agent_role
       FROM agent_tasks at JOIN agents a ON a.id=at.agent_id
       WHERE at.status='pending'
       ORDER BY at.priority DESC, at.created_at ASC`,
      []
    )
    res.json(tasks)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router
