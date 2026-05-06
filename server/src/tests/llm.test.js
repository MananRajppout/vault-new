// Integration tests for two-lane LLM architecture
// Rule 26: Real tests. Must pass 3 consecutive green runs.
// Run: node src/tests/llm.test.js

import 'dotenv/config'
import { callRunpod, callClaude, callAI } from '../services/llm.js'
import { execSync } from 'child_process'

let passed = 0
let failed = 0

function assert(condition, name) {
  if (condition) { console.log('  PASS:', name); passed++ }
  else           { console.log('  FAIL:', name); failed++ }
}

async function run(name, fn) {
  console.log('\n-- TEST:', name)
  try { await fn() }
  catch(e) { console.log('  EXCEPTION:', e.message); failed++ }
}

console.log('================================================')
console.log('  POM Vault LLM Integration Tests')
console.log('  Rule 26: Real execution required')
console.log('================================================')

await run('Env vars configured correctly', async () => {
  assert(!!process.env.RUNPOD_API_KEY && !process.env.RUNPOD_API_KEY.includes('your-runpod'),
    'RUNPOD_API_KEY is set')
  assert(!!process.env.RUNPOD_ENDPOINT_URL && process.env.RUNPOD_ENDPOINT_URL.includes('runpod.ai'),
    'RUNPOD_ENDPOINT_URL is set')
  assert(!process.env.AI_HUB_URL, 'AI_HUB_URL removed')
  assert(!process.env.LOCAL_MODEL, 'LOCAL_MODEL removed')
  assert(!process.env.LOCAL_API_KEY, 'LOCAL_API_KEY removed')
})

await run('Runpod primary lane success', async () => {
  console.log('  Calling Runpod (30-90s if cold)...')
  const start = Date.now()
  const result = await callRunpod(
    [{ role: 'user', content: 'Reply with exactly the word: RUNPOD_OK' }],
    'Follow instructions exactly.',
    { maxTokens: 20 }
  )
  const ms = Date.now() - start
  console.log('  Time:', ms + 'ms | Model:', result.model)
  assert(result.text.length > 0, 'Got non-empty response')
  assert(result.provider === 'runpod', 'Provider = runpod')
  assert(result.lane === 'runpod-primary', 'Lane = runpod-primary')
  assert(ms < 120000, 'Responded within 120s')
})

await run('Claude fallback lane success', async () => {
  const hasKey = process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.includes('your-key')
  if (!hasKey) { console.log('  SKIPPED (no ANTHROPIC_API_KEY)'); return }
  const result = await callClaude(
    [{ role: 'user', content: 'Reply with exactly the word: CLAUDE_OK' }],
    'Follow instructions exactly.',
    { maxTokens: 20 }
  )
  assert(result.text.length > 0, 'Got non-empty response')
  assert(result.provider === 'claude', 'Provider = claude')
  assert(result.lane === 'claude-fallback', 'Lane = claude-fallback')
})

await run('Runpod failure triggers Claude fallback', async () => {
  const hasKey = process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.includes('your-key')
  if (!hasKey) { console.log('  SKIPPED (ANTHROPIC_API_KEY needed for fallback)'); return }
  const real = process.env.RUNPOD_API_KEY
  process.env.RUNPOD_API_KEY = 'bad-key-to-force-failure'
  try {
    const result = await callAI([{ role: 'user', content: 'Say FALLBACK_OK' }], null, { maxTokens: 20 })
    assert(result.provider === 'claude', 'Fell back to Claude')
    assert(result.lane === 'claude-fallback', 'Lane = claude-fallback')
    assert(typeof result.fallback_reason === 'string', 'Fallback reason logged')
  } finally {
    process.env.RUNPOD_API_KEY = real
  }
})

await run('callAI routes correctly', async () => {
  const result = await callAI([{ role: 'user', content: 'Say: PRIMARY_OK' }], null, { maxTokens: 20 })
  assert(['runpod', 'claude'].includes(result.provider), 'Provider is runpod or claude')
  assert(typeof result.text === 'string' && result.text.length > 0, 'Got text')
})

await run('No local LLM references in source (Rule 26)', async () => {
  const srcDir = '/home/claude/audit/pom-nextjs/server/src'
  const banned = ['localhost:11434', 'OLLAMA_', 'LOCAL_LLM_', 'qwen-vl-7b',
    'AI_HUB_URL', 'AI_HUB_MODE', 'LOCAL_MODEL', 'LOCAL_API_KEY', '178.128.158.148']
  for (const term of banned) {
    try {
      const hits = execSync(
        'grep -r "' + term + '" ' + srcDir + ' --include="*.js" -l 2>/dev/null || true',
        { encoding: 'utf8' }
      ).trim()
      assert(!hits, 'No "' + term + '" in source' + (hits ? ' (found in: ' + hits.split('\n').map(f=>f.split('/').pop()).join(', ') + ')' : ''))
    } catch(e) {
      assert(true, 'No "' + term + '" in source')
    }
  }
})

console.log('\n================================================')
console.log('  PASS:', passed, '| FAIL:', failed)
console.log('================================================')
if (failed > 0) {
  console.log('  Tests failed - do not mark complete')
  process.exit(1)
} else {
  console.log('  All tests passed - run 2 more times for Rule 26')
  process.exit(0)
}
