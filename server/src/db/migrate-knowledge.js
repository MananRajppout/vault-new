import { query } from './index.js'
import 'dotenv/config'

async function migrate() {
  console.log('🔄 Running knowledge migrations...')

  await query(`
    CREATE TABLE IF NOT EXISTS knowledge_nuggets (
      id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      chat_id    TEXT,
      chat_title TEXT,
      category   TEXT NOT NULL,
      text       TEXT NOT NULL,
      source     TEXT DEFAULT 'claude',
      importance TEXT DEFAULT 'normal',
      tags       JSONB DEFAULT '[]',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  console.log('✅ knowledge_nuggets table')

  await query(`CREATE INDEX IF NOT EXISTS idx_kn_category ON knowledge_nuggets(category)`).catch(()=>{})
  await query(`CREATE INDEX IF NOT EXISTS idx_kn_importance ON knowledge_nuggets(importance)`).catch(()=>{})
  await query(`CREATE INDEX IF NOT EXISTS idx_kn_chat_id ON knowledge_nuggets(chat_id)`).catch(()=>{})

  // Rules engine table - stores persistent rules injected into every Claude call
  await query(`
    CREATE TABLE IF NOT EXISTS ai_rules (
      id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      title      TEXT NOT NULL,
      content    TEXT NOT NULL,
      category   TEXT DEFAULT 'general',
      active     BOOLEAN DEFAULT true,
      priority   INT DEFAULT 5,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  console.log('✅ ai_rules table')

  // Seed with POM rules if empty
  const existing = await query('SELECT COUNT(*) FROM ai_rules')
  if (parseInt(existing.rows[0].count) === 0) {
    const defaultRules = [
      ['Rule 1 — Working Frontend', 'Every deliverable must be a working frontend. Write → scan → fix ALL errors → verify → present. Never deliver broken code.', 'rules', 10],
      ['Rule 6 — Stack', 'Node.js + React stack. All programs read/write via Core API only. Every program needs: Ctrl+K, WebSocket, OAuth 2.0, Privacy/Blur Mode, widget layout, lazy loading, mobile view, inline AI.', 'architecture', 9],
      ['Rule 9 — Standalone HTML', 'Standalone HTML ships as .html, works offline, no npm/server. All 17 features. All data hardcoded for demo. Every button functional. HTML IS the program.', 'rules', 9],
      ['Rule 13 — 12 Docs Per Program', '12 docs per program: Discussion Brief, Tech Brief, Blueprint, Figma+UX Spec, Instruction Manual, Automation Guide, API Docs, DB Schema, Security Doc, Deployment Guide, Testing Doc, Changelog.', 'rules', 8],
      ['Rule 19 — Zero Network Dependencies', 'Zero network dependencies. All fonts = system stack or base64. No CDN, no Google Fonts, no Cloudflare. External requests = broken file.', 'rules', 8],
      ['Rule 26 — Zero Fake Data', 'Zero fake data / zero spoofing. No hardcoded demo numbers presented as working. Label unbuilt features "NOT BUILT YET".', 'rules', 10],
      ['Design System', 'Background #fefdf5, accent green #2d7a4f, hover #235f3d, border #d8d5c5. Fonts: Nunito (body), Playfair Display (headings), JetBrains Mono (code). Auto day/night theme.', 'ui', 7],
      ['POM Ecosystem', 'POM Vault is a private GitHub alternative. 12 programs total connected via Core API. Single SSO. Shared PostgreSQL+Redis. WebSocket event bus. All programs standalone if others offline.', 'architecture', 8],
    ]
    for (const [title, content, category, priority] of defaultRules) {
      await query(
        'INSERT INTO ai_rules (title, content, category, priority) VALUES ($1,$2,$3,$4)',
        [title, content, category, priority]
      ).catch(()=>{})
    }
    console.log('✅ Default POM rules seeded')
  }

  console.log('🎉 Knowledge migrations complete!')
  process.exit(0)
}

migrate().catch(err => {
  console.error('❌ Migration failed:', err.message)
  process.exit(1)
})
