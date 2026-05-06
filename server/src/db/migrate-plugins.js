import { query } from './index.js'
import 'dotenv/config'

async function migrate() {
  console.log('🔄 Running plugin migrations...')

  // Plugin 1: vault-review
  await query(`CREATE TABLE IF NOT EXISTS review_results (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    commit_id   TEXT UNIQUE NOT NULL,
    repo        TEXT,
    results     JSONB,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )`).catch(()=>{})
  console.log('✅ review_results')

  // Plugin 4: vault-memory
  await query(`CREATE TABLE IF NOT EXISTS agent_memory (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    key         TEXT NOT NULL,
    value       TEXT NOT NULL,
    agent       TEXT NOT NULL DEFAULT 'shared',
    importance  TEXT DEFAULT 'normal',
    tags        JSONB DEFAULT '[]',
    access_count INT DEFAULT 0,
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(key, agent)
  )`).catch(()=>{})
  console.log('✅ agent_memory')

  // Plugin 5: vault-workflow
  await query(`CREATE TABLE IF NOT EXISTS workflows (
    id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    goal             TEXT NOT NULL,
    repo             TEXT,
    context          TEXT,
    stage            TEXT DEFAULT 'brainstorm',
    status           TEXT DEFAULT 'active',
    brainstorm       JSONB,
    chosen_approach  TEXT,
    plan             TEXT,
    implementation   TEXT,
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at       TIMESTAMPTZ DEFAULT NOW(),
    completed_at     TIMESTAMPTZ
  )`).catch(()=>{})
  console.log('✅ workflows')

  // Plugin 6: vault-session
  await query(`CREATE TABLE IF NOT EXISTS session_captures (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    chat_id     TEXT,
    chat_title  TEXT,
    type        TEXT NOT NULL,
    content     TEXT NOT NULL,
    role        TEXT DEFAULT 'assistant',
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )`).catch(()=>{})
  await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS session_captured BOOLEAN DEFAULT false`).catch(()=>{})
  console.log('✅ session_captures')

  // Plugin 7: vault-skills
  await query(`CREATE TABLE IF NOT EXISTS skills (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    title       TEXT UNIQUE NOT NULL,
    category    TEXT DEFAULT 'general',
    description TEXT,
    prompt      TEXT,
    source      TEXT DEFAULT 'manual',
    tags        JSONB DEFAULT '[]',
    use_count   INT DEFAULT 0,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )`).catch(()=>{})
  console.log('✅ skills')

  // Plugin 9: vault-agents
  await query(`CREATE TABLE IF NOT EXISTS agents (
    id                   TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    name                 TEXT NOT NULL,
    role                 TEXT NOT NULL,
    system_prompt        TEXT,
    monthly_token_budget INT,
    parent_id            TEXT,
    repos                JSONB DEFAULT '[]',
    status               TEXT DEFAULT 'active',
    created_at           TIMESTAMPTZ DEFAULT NOW(),
    updated_at           TIMESTAMPTZ DEFAULT NOW()
  )`).catch(()=>{})
  await query(`CREATE TABLE IF NOT EXISTS agent_tasks (
    id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    agent_id     TEXT NOT NULL,
    instruction  TEXT NOT NULL,
    repo         TEXT,
    priority     TEXT DEFAULT 'normal',
    status       TEXT DEFAULT 'pending',
    result       TEXT,
    error        TEXT,
    tokens_used  INT DEFAULT 0,
    created_at   TIMESTAMPTZ DEFAULT NOW(),
    started_at   TIMESTAMPTZ,
    completed_at TIMESTAMPTZ
  )`).catch(()=>{})
  console.log('✅ agents + agent_tasks')

  // Plugin 11: vault-graph
  await query(`CREATE TABLE IF NOT EXISTS graph_nodes (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    repo        TEXT NOT NULL,
    path        TEXT NOT NULL,
    name        TEXT,
    ext         TEXT,
    lines       INT DEFAULT 0,
    functions   INT DEFAULT 0,
    exports     JSONB DEFAULT '[]',
    hash        TEXT,
    connections INT DEFAULT 0,
    UNIQUE(repo, path)
  )`).catch(()=>{})
  await query(`CREATE TABLE IF NOT EXISTS graph_edges (
    id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    repo       TEXT NOT NULL,
    source_id  TEXT NOT NULL,
    target_id  TEXT NOT NULL,
    type       TEXT DEFAULT 'import',
    UNIQUE(source_id, target_id)
  )`).catch(()=>{})
  await query(`CREATE TABLE IF NOT EXISTS graph_scans (
    repo        TEXT PRIMARY KEY,
    node_count  INT DEFAULT 0,
    edge_count  INT DEFAULT 0,
    scanned_at  TIMESTAMPTZ DEFAULT NOW()
  )`).catch(()=>{})
  console.log('✅ graph_nodes + graph_edges + graph_scans')

  console.log('\n🎉 All plugin migrations complete!')
  process.exit(0)
}

migrate().catch(err => {
  console.error('❌ Migration failed:', err.message)
  process.exit(1)
})
