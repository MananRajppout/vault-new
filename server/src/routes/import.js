// import.js — chat import routes
// 1. /api/import/platform — import JSON export (Claude/ChatGPT/Gemini)
// 2. /api/import/url — fetch public share URL and import

import { Router } from 'express'
import { query, getMany } from '../db/index.js'
import https from 'https'
import http from 'http'

const router = Router()

// ── HELPERS ───────────────────────────────────────────────────────────

function fetchUrl(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url)
    const lib = parsedUrl.protocol === 'https:' ? https : http
    const req = lib.request({
      hostname: parsedUrl.hostname,
      path: parsedUrl.pathname + parsedUrl.search,
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; POMVault/1.0)',
        'Accept': 'application/json, text/html, */*',
        ...headers
      }
    }, res => {
      let data = ''
      res.on('data', d => data += d)
      res.on('end', () => resolve({ status: res.statusCode, body: data, headers: res.headers }))
    })
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Request timed out')) })
    req.on('error', reject)
    req.end()
  })
}

async function saveChat(title, source, messages, repo = null) {
  const r = await query(
    'INSERT INTO chats (title, source, repo, starred) VALUES ($1,$2,$3,false) RETURNING *',
    [title || 'Imported Chat', source, repo]
  )
  const chat = r.rows[0]
  let saved = 0
  for (const msg of messages) {
    if (!msg.content?.trim()) continue
    await query(
      'INSERT INTO chat_messages (chat_id, role, content, source) VALUES ($1,$2,$3,$4)',
      [chat.id, msg.role, msg.content.slice(0, 100000), source]
    ).catch(() => {})
    saved++
  }
  await query('UPDATE chats SET updated_at=NOW() WHERE id=$1', [chat.id])
  return { chat, saved }
}

// ── PARSE CLAUDE EXPORT ────────────────────────────────────────────────
function parseClaudeExport(data) {
  const convs = Array.isArray(data) ? data : [data]
  const result = []
  for (const conv of convs) {
    const messages = []
    const rawMsgs = conv.chat_messages || conv.messages || []
    for (const msg of rawMsgs) {
      let content = ''
      if (typeof msg.content === 'string') content = msg.content
      else if (typeof msg.text === 'string') content = msg.text
      else if (Array.isArray(msg.content)) {
        content = msg.content.filter(b => b.type === 'text').map(b => b.text).join(' ')
      }
      const role = (msg.sender === 'human' || msg.role === 'user') ? 'user' : 'assistant'
      if (content.trim()) messages.push({ role, content })
    }
    if (messages.length) result.push({ title: conv.name || conv.title || 'Claude Chat', messages })
  }
  return result
}

// ── PARSE CHATGPT EXPORT ───────────────────────────────────────────────
function parseChatGPTExport(data) {
  const convs = Array.isArray(data) ? data : [data]
  const result = []
  for (const conv of convs) {
    const messages = []
    const mapping = conv.mapping || {}
    const nodes = Object.values(mapping).filter((n) => n.message?.content?.parts?.length)
    nodes.sort((a, b) => (a.message?.create_time || 0) - (b.message?.create_time || 0))
    for (const node of nodes) {
      const msg = node.message
      if (!msg) continue
      const content = msg.content?.parts?.filter((p) => typeof p === 'string').join(' ') || ''
      const role = msg.author?.role === 'user' ? 'user' : 'assistant'
      if (content.trim() && role !== 'system') messages.push({ role, content })
    }
    if (messages.length) result.push({ title: conv.title || 'ChatGPT Chat', messages })
  }
  return result
}

// ── PARSE GEMINI EXPORT ────────────────────────────────────────────────
function parseGeminiExport(data) {
  const items = Array.isArray(data) ? data : [data]
  const result = []
  for (const item of items) {
    if (!item.activity) continue
    const messages = []
    for (const act of item.activity) {
      if (act.query) messages.push({ role: 'user', content: act.query })
      if (act.response) messages.push({ role: 'assistant', content: act.response })
    }
    if (messages.length) result.push({ title: 'Gemini Chat ' + (item.date || ''), messages })
  }
  return result
}

// ── POST /api/import/platform ──────────────────────────────────────────
router.post('/platform', async (req, res) => {
  try {
    const { platform, json_data } = req.body
    if (!json_data) return res.status(400).json({ error: 'json_data required' })

    let conversations = []
    if (platform === 'claude')  conversations = parseClaudeExport(json_data)
    else if (platform === 'chatgpt') conversations = parseChatGPTExport(json_data)
    else if (platform === 'gemini')  conversations = parseGeminiExport(json_data)
    else conversations = parseClaudeExport(json_data) // try claude format as default

    if (!conversations.length) return res.status(400).json({ error: 'No conversations found in file. Make sure you selected the right platform.' })

    let saved = 0
    let totalMessages = 0
    for (const conv of conversations.slice(0, 500)) { // max 500 convs at once
      const r = await saveChat(conv.title, platform, conv.messages)
      saved++
      totalMessages += r.saved
    }

    res.json({ ok: true, saved, messages: totalMessages, platform })
  } catch(err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/import/url ───────────────────────────────────────────────
// Fetch a public Claude or ChatGPT share link and import the conversation
router.post('/url', async (req, res) => {
  try {
    const { url } = req.body
    if (!url?.trim()) return res.status(400).json({ error: 'url required' })

    let platform = 'other'
    let title = 'Imported Chat'
    let messages = []

    // ── CLAUDE share links ─────────────────────────────────────────────
    // Format: https://claude.ai/chat/share/UUID
    if (url.includes('claude.ai')) {
      platform = 'claude'
      // Try Claude's share API
      const shareId = url.split('/').pop()?.split('?')[0]
      if (!shareId) return res.status(400).json({ error: 'Invalid Claude share URL' })

      const r = await fetchUrl(`https://claude.ai/api/share/${shareId}`)
      if (r.status === 200) {
        try {
          const data = JSON.parse(r.body)
          title = data.name || data.title || 'Shared Claude Chat'
          const rawMsgs = data.chat_messages || data.messages || []
          for (const msg of rawMsgs) {
            let content = ''
            if (typeof msg.text === 'string') content = msg.text
            else if (Array.isArray(msg.content)) {
              content = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join(' ')
            }
            const role = msg.sender === 'human' ? 'user' : 'assistant'
            if (content.trim()) messages.push({ role, content })
          }
        } catch(e) {
          return res.status(400).json({ error: 'Could not parse Claude share response. The link may be expired or private.' })
        }
      } else if (r.status === 404) {
        return res.status(404).json({ error: 'Claude share link not found or expired. Make sure the conversation is set to public.' })
      } else {
        return res.status(400).json({ error: `Claude returned status ${r.status}. Link may be private or expired.` })
      }
    }

    // ── CHATGPT share links ────────────────────────────────────────────
    // Format: https://chatgpt.com/share/UUID
    else if (url.includes('chatgpt.com/share') || url.includes('chat.openai.com/share')) {
      platform = 'chatgpt'
      const shareId = url.split('/share/').pop()?.split('?')[0]
      if (!shareId) return res.status(400).json({ error: 'Invalid ChatGPT share URL' })

      // ChatGPT share API
      const r = await fetchUrl(`https://chatgpt.com/backend-api/share/${shareId}`, {
        'Accept': 'application/json'
      })

      if (r.status === 200) {
        try {
          const data = JSON.parse(r.body)
          title = data.title || 'Shared ChatGPT Chat'
          const mapping = data.mapping || {}
          const nodes = Object.values(mapping).filter((n) => n.message?.content?.parts?.length)
          nodes.sort((a, b) => (a.message?.create_time || 0) - (b.message?.create_time || 0))
          for (const node of nodes) {
            const msg = node.message
            if (!msg) continue
            const content = msg.content?.parts?.filter((p) => typeof p === 'string').join(' ') || ''
            const role = msg.author?.role === 'user' ? 'user' : 'assistant'
            if (content.trim() && role !== 'system') messages.push({ role, content })
          }
        } catch(e) {
          return res.status(400).json({ error: 'Could not parse ChatGPT share response.' })
        }
      } else {
        return res.status(400).json({ error: `ChatGPT returned status ${r.status}. Link may be private or expired.` })
      }
    }

    // ── UNSUPPORTED ────────────────────────────────────────────────────
    else {
      return res.status(400).json({ error: 'Unsupported URL. Supported: claude.ai share links, chatgpt.com share links.' })
    }

    if (!messages.length) {
      return res.status(400).json({ error: 'No messages found in shared conversation.' })
    }

    const { chat } = await saveChat(title, platform, messages)
    res.json({ ok: true, chat_id: chat.id, title, messages: messages.length, platform })
  } catch(err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/import/status — check if import route is live
router.get('/status', (req, res) => {
  res.json({ ok: true, supported: ['claude', 'chatgpt', 'gemini', 'url'] })
})

export default router