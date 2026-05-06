// llm.js — POM Vault LLM client
// Primary:  Runpod Serverless (Qwen2.5-VL-32B-Instruct-AWQ)
// Fallback: Claude API
// No local inference. No Ollama. No commented-out blocks.

import https from 'https'

const RUNPOD_URL   = process.env.RUNPOD_ENDPOINT_URL || ''
const RUNPOD_MODEL = process.env.RUNPOD_MODEL_NAME   || 'Qwen/Qwen2.5-VL-32B-Instruct-AWQ'
const RUNPOD_KEY   = process.env.RUNPOD_API_KEY       || ''
const CLAUDE_KEY   = process.env.ANTHROPIC_API_KEY    || ''
const CLAUDE_MODEL = process.env.CLAUDE_MODEL         || 'claude-sonnet-4-20250514'

// ── LOW-LEVEL HTTP POST ───────────────────────────────────────────────
function post(hostname, path, headers, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body)
    const req = https.request({
      hostname, path, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr), ...headers }
    }, res => {
      let data = ''
      res.on('data', d => data += d)
      res.on('end', () => {
        if (res.statusCode >= 500) {
          return reject(Object.assign(new Error('Server error ' + res.statusCode + ': ' + data.slice(0, 200)), { statusCode: res.statusCode }))
        }
        try { resolve(JSON.parse(data)) }
        catch(e) { reject(new Error('Invalid JSON response: ' + data.slice(0, 200))) }
      })
    })
    req.setTimeout(timeoutMs || 120000, () => {
      req.destroy()
      reject(Object.assign(new Error('Request timeout after ' + (timeoutMs || 120000) / 1000 + 's'), { timeout: true }))
    })
    req.on('error', reject)
    req.write(bodyStr)
    req.end()
  })
}

// ── RUNPOD CALL ───────────────────────────────────────────────────────
export async function callRunpod(messages, system, options = {}) {
  if (!RUNPOD_KEY) throw new Error('RUNPOD_API_KEY not set in .env')
  if (!RUNPOD_URL) throw new Error('RUNPOD_ENDPOINT_URL not set in .env')

  const url     = new URL('/chat/completions', RUNPOD_URL)
  const allMsgs = system
    ? [{ role: 'system', content: system }, ...messages]
    : messages

  const payload = {
    model:       RUNPOD_MODEL,
    messages:    allMsgs,
    max_tokens:  options.maxTokens || 4096,
    temperature: options.temperature || 0.7,
    stream:      false
  }

  const data = await post(
    url.hostname,
    url.pathname,
    { Authorization: 'Bearer ' + RUNPOD_KEY },
    payload,
    120000  // 120s — covers cold start up to 90s + inference
  )

  if (data.error) throw new Error('Runpod error: ' + (data.error.message || JSON.stringify(data.error)))

  const text = data.choices?.[0]?.message?.content
  if (!text) throw new Error('Runpod returned empty content')

  return {
    text,
    model:    data.model || RUNPOD_MODEL,
    provider: 'runpod',
    usage:    data.usage || {},
    lane:     'runpod-primary'
  }
}

// ── RUNPOD VISION CALL (image + text) ────────────────────────────────
export async function callRunpodVision(text, imageBase64OrUrl, system, options = {}) {
  if (!RUNPOD_KEY) throw new Error('RUNPOD_API_KEY not set in .env')
  if (!RUNPOD_URL) throw new Error('RUNPOD_ENDPOINT_URL not set in .env')

  const url = new URL('/chat/completions', RUNPOD_URL)

  // Build vision content
  const imageContent = imageBase64OrUrl.startsWith('http')
    ? { type: 'image_url', image_url: { url: imageBase64OrUrl } }
    : { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + imageBase64OrUrl } }

  const messages = [{ role: 'user', content: [{ type: 'text', text }, imageContent] }]
  if (system) messages.unshift({ role: 'system', content: system })

  const data = await post(
    url.hostname,
    url.pathname,
    { Authorization: 'Bearer ' + RUNPOD_KEY },
    { model: RUNPOD_MODEL, messages, max_tokens: options.maxTokens || 4096, stream: false },
    120000
  )

  if (data.error) throw new Error('Runpod vision error: ' + (data.error.message || JSON.stringify(data.error)))
  const responseText = data.choices?.[0]?.message?.content
  if (!responseText) throw new Error('Runpod vision returned empty content')

  return { text: responseText, model: data.model || RUNPOD_MODEL, provider: 'runpod', lane: 'runpod-vision' }
}

// ── CLAUDE CALL ───────────────────────────────────────────────────────
export async function callClaude(messages, system, options = {}) {
  if (!CLAUDE_KEY) throw new Error('ANTHROPIC_API_KEY not set in .env')

  const data = await post(
    'api.anthropic.com',
    '/v1/messages',
    { 'x-api-key': CLAUDE_KEY, 'anthropic-version': '2023-06-01' },
    {
      model:      CLAUDE_MODEL,
      max_tokens: options.maxTokens || 4096,
      system:     system || undefined,
      messages
    },
    60000
  )

  if (data.error) throw new Error('Claude error: ' + data.error.message)
  const text = data.content?.[0]?.text
  if (!text) throw new Error('Claude returned empty content')

  return {
    text,
    model:    data.model,
    provider: 'claude',
    usage:    data.usage || {},
    lane:     'claude-fallback'
  }
}

// ── MAIN ENTRY — callAI ───────────────────────────────────────────────
// All LLM calls in Vault go through this function.
// Runpod first. Claude fallback on 5xx, timeout, or network error.
export async function callAI(messages, system, options = {}) {
  const requestId = Math.random().toString(36).slice(2, 8)
  const start = Date.now()

  // Runpod primary
  try {
    const result = await callRunpod(messages, system, options)
    const ms = Date.now() - start
    console.log('[LLM]', requestId, 'runpod OK', ms + 'ms', result.model)
    return result
  } catch(runpodErr) {
    const ms = Date.now() - start
    const isColdStart = ms > 25000
    const shouldFallback = runpodErr.statusCode >= 500
      || runpodErr.timeout
      || runpodErr.code === 'ECONNREFUSED'
      || runpodErr.code === 'ENOTFOUND'

    console.log('[LLM]', requestId, 'runpod FAIL', ms + 'ms', runpodErr.message.slice(0, 80))

    if (!shouldFallback) {
      // Auth error, bad request, etc — don't mask with fallback
      throw runpodErr
    }

    // Claude fallback
    try {
      const result = await callClaude(messages, system, options)
      const totalMs = Date.now() - start
      console.log('[LLM]', requestId, 'claude-fallback OK', totalMs + 'ms')
      return {
        ...result,
        fallback_reason: runpodErr.message.slice(0, 100),
        cold_start: isColdStart
      }
    } catch(claudeErr) {
      console.log('[LLM]', requestId, 'claude-fallback FAIL', claudeErr.message.slice(0, 80))
      throw new Error('Both LLM providers failed. Runpod: ' + runpodErr.message.slice(0,100) + ' | Claude: ' + claudeErr.message.slice(0,100))
    }
  }
}

// ── HEALTH CHECK ──────────────────────────────────────────────────────
export async function checkRunpod() {
  if (!RUNPOD_KEY || !RUNPOD_URL) return { ok: false, reason: 'RUNPOD_API_KEY or RUNPOD_ENDPOINT_URL not configured' }
  try {
    const url = new URL('/models', RUNPOD_URL)
    const data = await post(url.hostname, url.pathname, { Authorization: 'Bearer ' + RUNPOD_KEY }, {}, 10000)
    return { ok: true, models: data?.data || [] }
  } catch(e) {
    return { ok: false, reason: e.message }
  }
}

export function coldStartWarning() {
  return 'Runpod worker is warming up — first request may take 30-90 seconds. Subsequent requests will be fast.'
}
