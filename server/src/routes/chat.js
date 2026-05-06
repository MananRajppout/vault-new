// chat.js — POM Vault chat routes
// LLM: Runpod Serverless (Qwen2.5-VL-32B-Instruct-AWQ) → Claude fallback
// See src/services/llm.js for the two-lane implementation

import { Router } from 'express'
import { query, getMany, getOne } from '../db/index.js'
import { callAI, callClaude, coldStartWarning } from '../services/llm.js'

const router = Router()

// POST /api/chat/send/:chatId — continue an existing chat
router.post('/send/:chatId', async (req, res) => {
  try {
    const { content } = req.body
    if (!content?.trim()) return res.status(400).json({ error: 'content required' })

    const chat = await getOne('SELECT * FROM chats WHERE id=$1', [req.params.chatId])
    if (!chat) return res.status(404).json({ error: 'Chat not found' })

    const history = await getMany(
      'SELECT role, content FROM chat_messages WHERE chat_id=$1 ORDER BY created_at ASC LIMIT 50',
      [req.params.chatId]
    )

    const messages = [
      ...history.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content })),
      { role: 'user', content }
    ]

    const result = await callAI(messages, null)

    await query(
      'INSERT INTO chat_messages (chat_id,role,content,source) VALUES ($1,$2,$3,$4)',
      [req.params.chatId, 'user', content, 'user']
    )
    await query(
      'INSERT INTO chat_messages (chat_id,role,content,source,model) VALUES ($1,$2,$3,$4,$5)',
      [req.params.chatId, 'assistant', result.text, result.provider, result.model]
    )
    await query('UPDATE chats SET updated_at=NOW() WHERE id=$1', [req.params.chatId])

    const response = {
      reply:    result.text,
      model:    result.model,
      provider: result.provider,
      lane:     result.lane
    }
    if (result.cold_start) response.warning = coldStartWarning()
    if (result.fallback_reason) response.fallback_reason = result.fallback_reason

    res.json(response)
  } catch(err) {
    console.error('[chat/send]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// POST /api/chat/new — start a new chat
router.post('/new', async (req, res) => {
  try {
    const { content, title, repo } = req.body
    if (!content?.trim()) return res.status(400).json({ error: 'content required' })

    const result = await callAI([{ role: 'user', content }], null)
    const chatTitle = title || content.slice(0, 60) + (content.length > 60 ? '...' : '')

    const r = await query(
      'INSERT INTO chats (title,source,repo,starred) VALUES ($1,$2,$3,false) RETURNING *',
      [chatTitle, 'vault', repo || null]
    )
    const chat = r.rows[0]

    await query(
      'INSERT INTO chat_messages (chat_id,role,content,source) VALUES ($1,$2,$3,$4)',
      [chat.id, 'user', content, 'user']
    )
    await query(
      'INSERT INTO chat_messages (chat_id,role,content,source,model) VALUES ($1,$2,$3,$4,$5)',
      [chat.id, 'assistant', result.text, result.provider, result.model]
    )

    const response = { chat_id: chat.id, reply: result.text, model: result.model, provider: result.provider, lane: result.lane }
    if (result.cold_start) response.warning = coldStartWarning()

    res.json(response)
  } catch(err) {
    res.status(500).json({ error: err.message })
  }
})

// GET /api/chat/models — list available models
router.get('/models', async (req, res) => {
  try {
    const hasRunpod = !!(process.env.RUNPOD_API_KEY && process.env.RUNPOD_ENDPOINT_URL)
    const hasClaude = !!(process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.includes('your-key'))

    res.json({
      models: [
        {
          id:        process.env.RUNPOD_MODEL_NAME || 'Qwen/Qwen2.5-VL-32B-Instruct-AWQ',
          name:      'Qwen2.5-VL-32B (Runpod)',
          provider:  'runpod',
          available: hasRunpod,
          primary:   true,
          icon:      '⚡',
          color:     '#22c55e',
          note:      hasRunpod ? 'First request may take 30-90s (cold start)' : 'RUNPOD_API_KEY not configured'
        },
        {
          id:        process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514',
          name:      'Claude Sonnet 4 (fallback)',
          provider:  'claude',
          available: hasClaude,
          primary:   false,
          icon:      '◆',
          color:     '#d97706',
          note:      hasClaude ? 'Used automatically when Runpod fails' : 'ANTHROPIC_API_KEY not configured'
        }
      ],
      architecture: 'runpod-primary / claude-fallback',
      runpod_endpoint: process.env.RUNPOD_ENDPOINT_URL || 'not configured',
      runpod_model:    process.env.RUNPOD_MODEL_NAME || 'Qwen/Qwen2.5-VL-32B-Instruct-AWQ'
    })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/chat/status — health check both lanes
router.get('/status', async (req, res) => {
  try {
    const { checkRunpod } = await import('../services/llm.js')
    const runpod = await checkRunpod()
    const hasClaude = !!(process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.includes('your-key'))

    res.json({
      runpod: {
        configured: !!(process.env.RUNPOD_API_KEY && process.env.RUNPOD_ENDPOINT_URL),
        endpoint:   process.env.RUNPOD_ENDPOINT_URL || 'not set',
        model:      process.env.RUNPOD_MODEL_NAME || 'Qwen/Qwen2.5-VL-32B-Instruct-AWQ',
        ...runpod
      },
      claude: {
        configured: hasClaude,
        model:      process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514'
      },
      architecture: 'runpod-primary / claude-fallback',
      cold_start_warning: 'First request after idle may take 30-90 seconds'
    })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export { callAI, callClaude }
export default router
