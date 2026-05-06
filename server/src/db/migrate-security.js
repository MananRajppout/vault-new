import { query } from './index.js'
import 'dotenv/config'

async function migrate() {
  console.log('🔄 Running security migrations...')

  // Add missing columns to users table
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active'`).catch(()=>{})
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS approved_by TEXT`).catch(()=>{})
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`).catch(()=>{})
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS features JSONB DEFAULT '[]'`).catch(()=>{})
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS activation_key_used TEXT`).catch(()=>{})
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ`).catch(()=>{})
  console.log('✅ users table updated')

  // Activation keys
  await query(`
    CREATE TABLE IF NOT EXISTS activation_keys (
      id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      key         TEXT UNIQUE NOT NULL,
      label       TEXT,
      role        TEXT DEFAULT 'developer',
      features    JSONB DEFAULT '[]',
      max_uses    INT DEFAULT 1,
      uses        INT DEFAULT 0,
      expires_at  TIMESTAMPTZ,
      created_by  TEXT,
      revoked     BOOLEAN DEFAULT false,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  console.log('✅ activation_keys table')

  // Push approvals
  await query(`
    CREATE TABLE IF NOT EXISTS push_approvals (
      id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      commit_id    TEXT NOT NULL,
      repo         TEXT NOT NULL,
      author_id    TEXT,
      author_email TEXT,
      message      TEXT,
      file_count   INT DEFAULT 0,
      status       TEXT DEFAULT 'pending',
      reviewed_by  TEXT,
      reviewed_at  TIMESTAMPTZ,
      review_note  TEXT,
      diff_summary JSONB DEFAULT '{}',
      created_at   TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  console.log('✅ push_approvals table')

  // Add status to commits
  await query(`ALTER TABLE commits ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'approved'`).catch(()=>{})
  await query(`ALTER TABLE commits ADD COLUMN IF NOT EXISTS approval_id TEXT`).catch(()=>{})
  console.log('✅ commits updated')

  // Add status to repos
  await query(`ALTER TABLE repos ADD COLUMN IF NOT EXISTS owner_id TEXT`).catch(()=>{})
  await query(`ALTER TABLE repos ADD COLUMN IF NOT EXISTS is_private BOOLEAN DEFAULT true`).catch(()=>{})
  console.log('✅ repos updated')

  // Download tracking
  await query(`
    CREATE TABLE IF NOT EXISTS download_log (
      id          SERIAL PRIMARY KEY,
      user_id     TEXT,
      user_email  TEXT,
      repo        TEXT,
      file_path   TEXT,
      action      TEXT DEFAULT 'download',
      ip          TEXT,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  console.log('✅ download_log table')

  // Ideas / Concepts board
  await query(`
    CREATE TABLE IF NOT EXISTS concepts (
      id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      number      SERIAL,
      title       TEXT NOT NULL,
      description TEXT,
      source_type TEXT,
      source_id   TEXT,
      source_chat TEXT,
      projects    JSONB DEFAULT '[]',
      tags        JSONB DEFAULT '[]',
      status      TEXT DEFAULT 'idea',
      priority    TEXT DEFAULT 'medium',
      assigned_to TEXT,
      created_at  TIMESTAMPTZ DEFAULT NOW(),
      updated_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  console.log('✅ concepts table')

  // Add pinned/starred to chats
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS starred BOOLEAN DEFAULT false`).catch(()=>{})
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS sort_order INT DEFAULT 0`).catch(()=>{})
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS projects JSONB DEFAULT '[]'`).catch(()=>{})
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS highlights JSONB DEFAULT '[]'`).catch(()=>{})
  console.log('✅ chats updated')

  // Chat artifacts (downloads)
  await query(`
    CREATE TABLE IF NOT EXISTS chat_artifacts (
      id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      chat_id     TEXT REFERENCES chats(id) ON DELETE CASCADE,
      message_id  INT,
      filename    TEXT,
      content     TEXT,
      type        TEXT DEFAULT 'file',
      size        INT,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  console.log('✅ chat_artifacts table')

  // Merge approvals
  await query(`ALTER TABLE merge_sessions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'draft'`).catch(()=>{})
  await query(`ALTER TABLE merge_sessions ADD COLUMN IF NOT EXISTS approved_by TEXT`).catch(()=>{})
  await query(`ALTER TABLE merge_sessions ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`).catch(()=>{})
  await query(`ALTER TABLE merge_sessions ADD COLUMN IF NOT EXISTS review_note TEXT`).catch(()=>{})
  console.log('✅ merge_sessions updated')

  console.log('\n🎉 Security migrations complete!\n')
  process.exit(0)
}

migrate().catch(err => {
  console.error('❌ Migration failed:', err.message)
  process.exit(1)
})

// Run separately if needed
async function migrateExternalId() {
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS external_id TEXT`).catch(()=>{})
  await query(`CREATE INDEX IF NOT EXISTS idx_chats_external_id ON chats(external_id) WHERE external_id IS NOT NULL`).catch(()=>{})
  console.log('✅ chats.external_id column')
}

// Background tasks table for async AI work
async function migrateBgTasks() {
  await query(`
    CREATE TABLE IF NOT EXISTS bg_tasks (
      id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      instruction  TEXT NOT NULL,
      repo         TEXT,
      file_path    TEXT,
      model        TEXT DEFAULT 'claude',
      model_used   TEXT,
      type         TEXT DEFAULT 'general',
      status       TEXT DEFAULT 'queued',
      result       TEXT,
      error        TEXT,
      created_by   TEXT,
      created_at   TIMESTAMPTZ DEFAULT NOW(),
      started_at   TIMESTAMPTZ,
      completed_at TIMESTAMPTZ
    )
  `).catch(()=>{})
  console.log('✅ bg_tasks table')
}
migrateBgTasks()

// Rules engine tables
async function migrateRulesAndScanner() {
  await query(`
    CREATE TABLE IF NOT EXISTS rules (
      id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      owner_id      TEXT NOT NULL,
      title         TEXT NOT NULL,
      content       TEXT NOT NULL,
      scope         TEXT DEFAULT 'global',
      priority      INT DEFAULT 50,
      always_inject BOOLEAN DEFAULT true,
      active        BOOLEAN DEFAULT true,
      created_at    TIMESTAMPTZ DEFAULT NOW(),
      updated_at    TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(()=>{})
  console.log('✅ rules table')

  await query(`
    CREATE TABLE IF NOT EXISTS scanner_findings (
      id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      owner_id   TEXT NOT NULL,
      type       TEXT DEFAULT 'info',
      title      TEXT NOT NULL,
      message    TEXT,
      repo       TEXT,
      source     TEXT,
      url        TEXT,
      dismissed  BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(()=>{})
  console.log('✅ scanner_findings table')

  await query(`
    CREATE TABLE IF NOT EXISTS scanner_runs (
      id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      owner_id      TEXT NOT NULL UNIQUE,
      status        TEXT DEFAULT 'idle',
      finding_count INT DEFAULT 0,
      completed_at  TIMESTAMPTZ,
      created_at    TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(()=>{})
  console.log('✅ scanner_runs table')

  await query(`
    CREATE TABLE IF NOT EXISTS context_snapshots (
      id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      owner_id    TEXT NOT NULL,
      repo        TEXT,
      snapshot    TEXT NOT NULL,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(()=>{})
  console.log('✅ context_snapshots table')
}
migrateRulesAndScanner()

// Chat categories
async function migrateChatCategories() {
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'uncategorized'`).catch(()=>{})
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS category_confidence FLOAT DEFAULT 0`).catch(()=>{})
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS key_points JSONB DEFAULT '[]'`).catch(()=>{})
  await query(`CREATE INDEX IF NOT EXISTS idx_chats_category ON chats(category)`).catch(()=>{})
  console.log('✅ chat categories migration')
}
migrateChatCategories()
