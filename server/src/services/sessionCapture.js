// vault-session — auto-captures decisions from chat, injects into next session (claude-mem)
import { query, getMany, getOne } from '../db/index.js'

const CAPTURE_PATTERNS = [
  { type: 'decision',    re: /\b(decided|agreed|confirmed|locked|we will|we won't|final decision|going with)\b/i },
  { type: 'rule',        re: /\b(rule|must|never|always|required|mandatory|policy|standard)\b/i },
  { type: 'bug_fix',     re: /\b(fixed|resolved|the issue was|the problem was|root cause|the fix)\b/i },
  { type: 'architecture',re: /\b(architecture|stack|we use|using|built with|structure|design pattern)\b/i },
  { type: 'task',        re: /\b(todo|next step|need to|should|will|going to|action item)\b/i },
]

export async function captureSession(chatId) {
  try {
    const chat = await getOne('SELECT * FROM chats WHERE id=$1', [chatId])
    if (!chat) return { captured: 0 }

    const messages = await getMany(
      'SELECT role, content, created_at FROM chat_messages WHERE chat_id=$1 ORDER BY created_at ASC',
      [chatId]
    )
    if (messages.length < 2) return { captured: 0 }

    // Extract key sentences per type
    const captures = []
    for (const msg of messages) {
      const text = msg.content || ''
      const sentences = text.split(/[.!?\n]/).filter(s => s.trim().length > 30)
      for (const sentence of sentences) {
        const s = sentence.trim()
        for (const pattern of CAPTURE_PATTERNS) {
          if (pattern.re.test(s)) {
            captures.push({
              chat_id:    chatId,
              chat_title: chat.title,
              type:       pattern.type,
              content:    s.slice(0, 500),
              role:       msg.role,
              created_at: msg.created_at
            })
            break
          }
        }
        if (captures.length >= 30) break
      }
      if (captures.length >= 30) break
    }

    // Save to session_captures table
    let saved = 0
    for (const cap of captures) {
      await query(
        `INSERT INTO session_captures (chat_id, chat_title, type, content, role)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT DO NOTHING`,
        [cap.chat_id, cap.chat_title, cap.type, cap.content, cap.role]
      ).catch(() => {})
      saved++
    }

    // Mark chat as captured
    await query('UPDATE chats SET session_captured=true WHERE id=$1', [chatId]).catch(() => {})

    return { captured: saved, total: captures.length }
  } catch(e) {
    console.error('[sessionCapture] Error:', e.message)
    return { captured: 0, error: e.message }
  }
}

export async function buildSessionContext(repo, limit = 5) {
  try {
    // Get most recent captures, weighted by type
    const caps = await getMany(
      `SELECT type, content, chat_title, created_at FROM session_captures
       WHERE ($1::text IS NULL OR chat_title ILIKE $2)
       ORDER BY
         CASE type
           WHEN 'rule'         THEN 1
           WHEN 'decision'     THEN 2
           WHEN 'architecture' THEN 3
           WHEN 'bug_fix'      THEN 4
           ELSE 5
         END,
         created_at DESC
       LIMIT $3`,
      [repo || null, repo ? '%' + repo + '%' : '%', limit * 5]
    )
    if (!caps.length) return ''

    // Group by type
    const grouped = {}
    caps.forEach(c => {
      if (!grouped[c.type]) grouped[c.type] = []
      if (grouped[c.type].length < limit) grouped[c.type].push(c)
    })

    let context = '## Session Memory — Previous Decisions\n\n'
    const labels = { rule:'Rules', decision:'Decisions Made', architecture:'Architecture', bug_fix:'Bugs Fixed', task:'Open Tasks' }
    for (const [type, items] of Object.entries(grouped)) {
      context += `### ${labels[type] || type}\n`
      items.forEach(i => { context += `- ${i.content}\n` })
      context += '\n'
    }
    return context
  } catch(e) {
    return ''
  }
}
