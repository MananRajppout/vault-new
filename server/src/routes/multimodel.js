// multimodel.js — AI Studio multi-model chat + background tasks
// All calls go through src/services/llm.js (Runpod primary, Claude fallback)

import { Router } from 'express'
import { query, getMany } from '../db/index.js'
import { callAI, callRunpod, callClaude, coldStartWarning } from '../services/llm.js'
import https from 'https'

const router = Router()

// ── OPENAI / GEMINI direct calls (for explicit model selection in Studio)
function callOpenAI(messages, system, model) {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey?.length) return Promise.reject(new Error('OPENAI_API_KEY not configured'))
  return new Promise((resolve, reject) => {
    const msgs = system ? [{ role: 'system', content: system }, ...messages] : messages
    const body = JSON.stringify({ model: model || 'gpt-4o', messages: msgs, max_tokens: 4096 })
    const req = https.request({
      hostname: 'api.openai.com', path: '/v1/chat/completions', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey, 'Content-Length': Buffer.byteLength(body) }
    }, res => {
      let data = ''
      res.on('data', d => data += d)
      res.on('end', () => {
        try { const p = JSON.parse(data); if (p.error) return reject(new Error(p.error.message)); resolve({ text: p.choices[0].message.content, model: p.model, provider: 'openai', lane: 'openai-direct' }) }
        catch(e) { reject(e) }
      })
    })
    req.on('error', reject); req.write(body); req.end()
  })
}

function callGemini(messages, system, model) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey?.length) return Promise.reject(new Error('GEMINI_API_KEY not configured'))
  return new Promise((resolve, reject) => {
    const contents = messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))
    const body = JSON.stringify({ contents, systemInstruction: system ? { parts: [{ text: system }] } : undefined, generationConfig: { maxOutputTokens: 4096 } })
    const path = '/v1beta/models/' + (model || 'gemini-1.5-pro') + ':generateContent?key=' + apiKey
    const req = https.request({ hostname: 'generativelanguage.googleapis.com', path, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
      let data = ''
      res.on('data', d => data += d)
      res.on('end', () => {
        try { const p = JSON.parse(data); if (p.error) return reject(new Error(p.error.message)); resolve({ text: p.candidates[0].content.parts[0].text, model: model || 'gemini-1.5-pro', provider: 'gemini', lane: 'gemini-direct' }) }
        catch(e) { reject(e) }
      })
    })
    req.on('error', reject); req.write(body); req.end()
  })
}

// ── AUTOCOMPLETE ──────────────────────────────────────────────────────
router.post('/autocomplete', async (req, res) => {
  try {
    const { text, language } = req.body
    if (!text) return res.status(400).json({ error: 'text required' })

    const system = 'You are a code autocomplete engine. Return ONLY the completion — no explanation, no markdown, no backticks. Complete the current line or 1-3 lines max. Language: ' + (language || 'code')
    const msgs = [{ role: 'user', content: 'Complete this code: ' + text.slice(-500) }]

    const result = await callAI(msgs, system, { maxTokens: 512 })
    const response = { completion: result.text, model: result.model, provider: result.provider, lane: result.lane }
    if (result.cold_start) response.warning = coldStartWarning()
    res.json(response)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// ── MULTI-MODEL CHAT ──────────────────────────────────────────────────
router.post('/chat', async (req, res) => {
  try {
    const { messages, model, system, chat_id } = req.body
    if (!messages?.length) return res.status(400).json({ error: 'messages required' })

    let result
    if (model?.startsWith('gpt'))       result = await callOpenAI(messages, system, model)
    else if (model?.startsWith('gemini')) result = await callGemini(messages, system, model)
    else if (model?.startsWith('claude')) result = await callClaude(messages, system)
    else result = await callAI(messages, system)  // default: Runpod → Claude

    if (chat_id) {
      const userMsg = messages[messages.length - 1]
      await query('INSERT INTO chat_messages (chat_id,role,content,source,model) VALUES ($1,$2,$3,$4,$5)',
        [chat_id, 'user', userMsg.content, 'user', null]).catch(() => {})
      await query('INSERT INTO chat_messages (chat_id,role,content,source,model) VALUES ($1,$2,$3,$4,$5)',
        [chat_id, 'assistant', result.text, result.provider, result.model]).catch(() => {})
      await query('UPDATE chats SET updated_at=NOW() WHERE id=$1', [chat_id]).catch(() => {})
    }

    const response = { ...result }
    if (result.cold_start) response.warning = coldStartWarning()
    res.json(response)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// ── BACKGROUND TASK ───────────────────────────────────────────────────
router.post('/task', async (req, res) => {
  try {
    const { instruction, repo, file_path, model, type } = req.body
    if (!instruction) return res.status(400).json({ error: 'instruction required' })

    const r = await query(
      "INSERT INTO bg_tasks (instruction,repo,file_path,model,type,status,created_by) VALUES ($1,$2,$3,$4,$5,'queued',$6) RETURNING *",
      [instruction, repo || null, file_path || null, model || 'runpod', type || 'general', req.user.id]
    )
    const task = r.rows[0]

    runTask(task).catch(err => {
      query('UPDATE bg_tasks SET status=$1,error=$2,completed_at=NOW() WHERE id=$3', ['failed', err.message, task.id]).catch(() => {})
    })

    res.json({ task_id: task.id, status: 'queued', note: 'First task may take 30-90s if Runpod worker is cold' })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

async function runTask(task) {
  await query("UPDATE bg_tasks SET status='running',started_at=NOW() WHERE id=$1", [task.id])
  const system = 'You are an AI coding assistant. Repo: ' + (task.repo || 'unknown') + '. Complete the task thoroughly and precisely.'
  const messages = [{ role: 'user', content: task.instruction }]

  let result
  if (task.model?.startsWith('gpt'))       result = await callOpenAI(messages, system, task.model)
  else if (task.model?.startsWith('gemini')) result = await callGemini(messages, system, task.model)
  else if (task.model?.startsWith('claude')) result = await callClaude(messages, system)
  else result = await callAI(messages, system)

  await query(
    'UPDATE bg_tasks SET status=$1,result=$2,model_used=$3,completed_at=NOW() WHERE id=$4',
    ['completed', result.text, result.model + ' via ' + result.lane, task.id]
  )
}

// GET /api/multimodel/tasks
router.get('/tasks', async (req, res) => {
  try {
    const tasks = await getMany(
      'SELECT id,instruction,repo,type,status,model,model_used,error,created_at,started_at,completed_at,LEFT(result,500) as result_preview FROM bg_tasks WHERE created_by=$1 ORDER BY created_at DESC LIMIT 50',
      [req.user.id]
    )
    res.json(tasks)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

router.get('/tasks/:id', async (req, res) => {
  try {
    const { getOne } = await import('../db/index.js')
    const task = await getOne('SELECT * FROM bg_tasks WHERE id=$1', [req.params.id])
    if (!task) return res.status(404).json({ error: 'Not found' })
    res.json(task)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/multimodel/models
router.get('/models', async (req, res) => {
  try {
    const hasRunpod = !!(process.env.RUNPOD_API_KEY && process.env.RUNPOD_ENDPOINT_URL)
    const hasClaude = !!(process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.includes('your-key'))
    const hasOpenAI = !!(process.env.OPENAI_API_KEY?.length > 10)
    const hasGemini = !!(process.env.GEMINI_API_KEY?.length > 10)

    const models = [
      { id: process.env.RUNPOD_MODEL_NAME || 'Qwen/Qwen2.5-VL-32B-Instruct-AWQ', name: 'Qwen2.5-VL-32B (Runpod)', provider: 'runpod', available: hasRunpod, primary: true, icon: '⚡', color: '#22c55e' },
      { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', provider: 'claude', available: hasClaude, icon: '◆', color: '#d97706' },
      { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku', provider: 'claude', available: hasClaude, icon: '◆', color: '#d97706' },
    ]
    if (hasOpenAI) models.push({ id: 'gpt-4o', name: 'GPT-4o', provider: 'openai', available: true, icon: '⬡', color: '#10a37f' })
    if (hasGemini) models.push({ id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', provider: 'gemini', available: true, icon: '✦', color: '#4285f4' })

    res.json(models)
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router
