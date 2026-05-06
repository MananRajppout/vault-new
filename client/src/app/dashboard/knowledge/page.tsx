'use client'
import { useEffect, useState, useRef } from 'react'
import { api } from '@/lib/api'

const CATS: Record<string, { icon: string; label: string; desc: string; color: string }> = {
  rules:        { icon: '📜', label: 'Rules & Decisions',       desc: 'Standing rules, locked decisions',          color: '#ef4444' },
  architecture: { icon: '🏗️', label: 'Architecture',            desc: 'System design, stack, data flow',           color: '#8b5cf6' },
  features:     { icon: '✨', label: 'Features & Requirements', desc: 'What needs to be built, specs',             color: '#f59e0b' },
  bugs:         { icon: '🐛', label: 'Bugs & Fixes',            desc: 'Known bugs, fixes, error patterns',         color: '#ef4444' },
  api:          { icon: '🔌', label: 'API & Integrations',      desc: 'Endpoints, third-party, webhooks',          color: '#10a37f' },
  database:     { icon: '🗄️', label: 'Database & Schema',       desc: 'Tables, migrations, queries',               color: '#06b6d4' },
  security:     { icon: '🔐', label: 'Security',                desc: 'Auth, encryption, tokens',                  color: '#dc2626' },
  deployment:   { icon: '🚀', label: 'Deployment & DevOps',     desc: 'Servers, PM2, nginx, env vars',             color: '#7c3aed' },
  ai:           { icon: '🤖', label: 'AI & Models',             desc: 'Prompts, models, Claude rules',             color: '#d97706' },
  ui:           { icon: '🎨', label: 'UI & Design',             desc: 'Components, CSS, design system',            color: '#ec4899' },
  business:     { icon: '💼', label: 'Business & Strategy',     desc: 'Goals, plans, priorities',                  color: '#059669' },
  research:     { icon: '🔬', label: 'Research & Learning',     desc: 'New tech, experiments, findings',           color: '#4f6ef7' },
}

type View = 'dashboard' | 'category' | 'search' | 'rules' | 'add'

export default function KnowledgePage() {
  const [view, setView]           = useState<View>('dashboard')
  const [cats, setCats]           = useState<Record<string, any>>({})
  const [activeCategory, setActiveCat] = useState('')
  const [nuggets, setNuggets]     = useState<any[]>([])
  const [searchQ, setSearchQ]     = useState('')
  const [searchRes, setSearchRes] = useState<any>(null)
  const [searching, setSearching] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [processMsg, setProcessMsg] = useState('')
  const [rules, setRules]         = useState<any[]>([])
  const [editingNugget, setEditingNugget] = useState<any>(null)
  const [newNugget, setNewNugget] = useState({ text: '', category: 'rules', importance: 'normal' })
  const [copyMsg, setCopyMsg]     = useState('')
  const searchRef = useRef<any>(null)

  useEffect(() => { loadCategories() }, [])

  async function loadCategories() {
    const r = await api('GET', '/api/knowledge/categories')
    if (r.ok) setCats(r.data)
  }

  async function openCategory(cat: string) {
    setActiveCat(cat)
    setView('category')
    const r = await api('GET', `/api/knowledge/nuggets?category=${cat}&limit=200`)
    if (r.ok) setNuggets(r.data)
  }

  async function doSearch(q: string) {
    if (!q.trim()) { setSearchRes(null); return }
    setSearching(true)
    const r = await api('GET', `/api/knowledge/search?q=${encodeURIComponent(q)}`)
    if (r.ok) setSearchRes(r.data)
    setSearching(false)
  }

  async function processAll() {
    setProcessing(true)
    setProcessMsg('Starting...')
    const r = await api('POST', '/api/knowledge/process-all', {})
    if (r.ok) {
      setProcessMsg(`Processing ${r.data.total} chats in background — refresh in 30 seconds`)
      setTimeout(() => { loadCategories(); setProcessMsg('') }, 35000)
    }
    setProcessing(false)
  }

  async function deleteNugget(id: string) {
    await api('DELETE', `/api/knowledge/nuggets/${id}`)
    setNuggets(p => p.filter(n => n.id !== id))
    loadCategories()
  }

  async function saveNugget(id: string, text: string, category: string, importance: string) {
    await api('PATCH', `/api/knowledge/nuggets/${id}`, { text, category, importance })
    setNuggets(p => p.map(n => n.id === id ? { ...n, text, category, importance } : n))
    setEditingNugget(null)
  }

  async function addNugget() {
    if (!newNugget.text.trim()) return
    const r = await api('POST', '/api/knowledge/nuggets', newNugget)
    if (r.ok) {
      setNuggets(p => [r.data, ...p])
      setNewNugget({ text: '', category: 'rules', importance: 'normal' })
      setView('dashboard')
      loadCategories()
    }
  }

  async function copyContext() {
    const r = await api('GET', '/api/knowledge/context?limit=3')
    if (r.ok) {
      navigator.clipboard.writeText(r.data.context)
      setCopyMsg('✅ Context copied! Paste at the start of any Claude conversation.')
      setTimeout(() => setCopyMsg(''), 4000)
    }
  }

  const totalNuggets = Object.values(cats).reduce((a: number, c: any) => a + (c.count || 0), 0)
  const highCount = nuggets.filter(n => n.importance === 'high').length

  // ── DASHBOARD ─────────────────────────────────────────────────────
  if (view === 'dashboard') return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 2 }}>🧠 Knowledge Engine</div>
          <div style={{ fontSize: 11, color: 'var(--t3)' }}>All your chats organized into 12 categories — nothing forgotten</div>
        </div>
        <button onClick={copyContext} className="btn btn-grn btn-sm">📋 Copy Context for Claude</button>
        <button onClick={() => { setView('search'); setTimeout(() => searchRef.current?.focus(), 100) }} className="btn btn-sm">🔍 Search</button>
        <button onClick={processAll} disabled={processing} className="btn btn-pri btn-sm">
          {processing ? '⚙️ Processing...' : '⚡ Process All Chats'}
        </button>
        <button onClick={() => setView('add')} className="btn btn-sm">+ Add</button>
      </div>

      {processMsg && <div style={{ background: '#4f6ef710', border: '1px solid #4f6ef730', borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 11, color: 'var(--a2)' }}>⚙️ {processMsg}</div>}
      {copyMsg    && <div style={{ background: '#22c55e10', border: '1px solid #22c55e30', borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 11, color: 'var(--grn)' }}>{copyMsg}</div>}

      {/* Stats */}
      <div className="g4" style={{ marginBottom: 16 }}>
        <div className="stat"><div className="sv" style={{ color: 'var(--acc)' }}>{totalNuggets}</div><div className="sl">Total Nuggets</div></div>
        <div className="stat"><div className="sv" style={{ color: 'var(--red)' }}>{Object.values(cats).filter((c: any) => c.count > 0).length}</div><div className="sl">Active Categories</div></div>
        <div className="stat"><div className="sv" style={{ color: 'var(--amb)' }}>{(cats as any).rules?.count || 0}</div><div className="sl">Rules Captured</div></div>
        <div className="stat"><div className="sv" style={{ color: 'var(--grn)' }}>12</div><div className="sl">Categories</div></div>
      </div>

      {/* How it works */}
      {totalNuggets === 0 && (
        <div style={{ background: '#4f6ef708', border: '1px solid #4f6ef730', borderRadius: 10, padding: 16, marginBottom: 16, lineHeight: 1.9 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--a2)', marginBottom: 8 }}>🚀 Getting Started</div>
          <div style={{ fontSize: 12, color: 'var(--t2)' }}>
            1. First import your Claude conversations in <a href="/dashboard/chats" style={{ color: 'var(--a2)' }}>Chats →</a><br/>
            2. Click <strong style={{ color: 'var(--acc)' }}>⚡ Process All Chats</strong> above<br/>
            3. Wait ~30 seconds — Vault reads every message and extracts key knowledge<br/>
            4. Everything gets sorted into 12 categories automatically<br/>
            5. Click <strong style={{ color: 'var(--grn)' }}>📋 Copy Context for Claude</strong> to paste into any new Claude session
          </div>
        </div>
      )}

      {/* 12 Category grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
        {Object.entries(CATS).map(([key, cat]) => {
          const count = (cats[key] as any)?.count || 0
          return (
            <div key={key} onClick={() => openCategory(key)} style={{
              background: 'var(--bg2)', border: `1px solid ${count > 0 ? cat.color + '40' : 'var(--b)'}`,
              borderRadius: 10, padding: 14, cursor: 'pointer', transition: '.12s',
              borderLeft: `4px solid ${count > 0 ? cat.color : 'var(--b)'}`,
              opacity: count === 0 ? 0.6 : 1
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span style={{ fontSize: 20 }}>{cat.icon}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>{cat.label}</div>
                  <div style={{ fontSize: 10, color: 'var(--t3)' }}>{cat.desc}</div>
                </div>
                <div style={{
                  background: count > 0 ? cat.color + '20' : 'var(--bg3)',
                  color: count > 0 ? cat.color : 'var(--t3)',
                  border: `1px solid ${count > 0 ? cat.color + '40' : 'var(--b)'}`,
                  borderRadius: 99, padding: '2px 10px', fontSize: 12, fontWeight: 800
                }}>{count}</div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )

  // ── SEARCH ────────────────────────────────────────────────────────
  if (view === 'search') return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <button className="btn btn-sm" onClick={() => { setView('dashboard'); setSearchRes(null) }}>← Back</button>
        <span style={{ fontSize: 14, fontWeight: 700 }}>🔍 Search All Knowledge</span>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input ref={searchRef} value={searchQ} onChange={e => setSearchQ(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && doSearch(searchQ)}
          placeholder="Search rules, bugs, features, decisions, code patterns..."
          style={{ flex: 1, padding: '10px 14px', fontSize: 14 }} />
        <button className="btn btn-pri" onClick={() => doSearch(searchQ)} style={{ padding: '10px 20px' }}>
          {searching ? '...' : '🔍 Search'}
        </button>
      </div>

      {searchRes && (
        <div>
          {/* Nuggets */}
          {searchRes.nuggets?.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--t3)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 10 }}>
                💡 Knowledge Nuggets ({searchRes.nuggets.length})
              </div>
              {searchRes.nuggets.map((n: any) => {
                const cat = CATS[n.category]
                return (
                  <div key={n.id} className="card" style={{ marginBottom: 6, borderLeft: `3px solid ${cat?.color || 'var(--acc)'}` }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <span style={{ fontSize: 14, flexShrink: 0 }}>{cat?.icon || '💡'}</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 12, lineHeight: 1.7, marginBottom: 4 }}>{n.text}</div>
                        <div style={{ fontSize: 10, color: 'var(--t3)', display: 'flex', gap: 8 }}>
                          <span style={{ color: cat?.color }}>{cat?.label}</span>
                          {n.importance === 'high' && <span style={{ color: 'var(--red)', fontWeight: 700 }}>⚡ High Priority</span>}
                          {n.chat_title && <span>from: {n.chat_title.slice(0, 40)}</span>}
                        </div>
                      </div>
                      <button onClick={() => openCategory(n.category)} className="btn btn-sm" style={{ fontSize: 10 }}>View →</button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Chat messages */}
          {searchRes.messages?.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--t3)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 10 }}>
                💬 Inside Conversations ({searchRes.messages.length})
              </div>
              {searchRes.messages.map((m: any, i: number) => (
                <div key={i} className="card" style={{ marginBottom: 6 }}>
                  <div style={{ fontSize: 10, color: 'var(--a2)', fontWeight: 600, marginBottom: 4 }}>
                    {m.role === 'assistant' ? '◆ Claude' : '👤 You'} — {m.chat_title}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--t2)', lineHeight: 1.7 }}>
                    {m.content.slice(0, 300)}{m.content.length > 300 ? '...' : ''}
                  </div>
                  <a href={`/dashboard/chats`} style={{ fontSize: 10, color: 'var(--a2)', marginTop: 4, display: 'block' }}>Open chat →</a>
                </div>
              ))}
            </div>
          )}

          {/* Matching chats */}
          {searchRes.chats?.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--t3)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 10 }}>
                📁 Matching Chats ({searchRes.chats.length})
              </div>
              {searchRes.chats.map((c: any) => (
                <div key={c.id} className="card" style={{ marginBottom: 6, cursor: 'pointer' }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{c.title}</div>
                  <div style={{ fontSize: 10, color: 'var(--t3)' }}>{c.msg_count} messages · {new Date(c.updated_at).toLocaleDateString()}</div>
                </div>
              ))}
            </div>
          )}

          {!searchRes.nuggets?.length && !searchRes.messages?.length && !searchRes.chats?.length && (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--t3)' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>🔍</div>
              <div>No results for "{searchQ}"</div>
              <div style={{ fontSize: 11, marginTop: 6 }}>Try processing your chats first with ⚡ Process All Chats</div>
            </div>
          )}
        </div>
      )}

      {!searchRes && !searching && (
        <div style={{ textAlign: 'center', padding: 60, color: 'var(--t3)' }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>🔍</div>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Search everything Claude ever told you</div>
          <div style={{ fontSize: 12 }}>Rules · Bugs · Features · Architecture · Security · Deployments</div>
        </div>
      )}
    </div>
  )

  // ── ADD NUGGET ────────────────────────────────────────────────────
  if (view === 'add') return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <button className="btn btn-sm" onClick={() => setView('dashboard')}>← Back</button>
        <span style={{ fontSize: 14, fontWeight: 700 }}>+ Add Knowledge</span>
      </div>
      <div className="card" style={{ maxWidth: 600 }}>
        <div style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Knowledge text</label>
          <textarea rows={4} value={newNugget.text}
            onChange={e => setNewNugget(p => ({ ...p, text: e.target.value }))}
            placeholder="e.g. Rule: Never use external CDN links — all fonts must be base64 or system stack"
            style={{ lineHeight: 1.7 }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
          <div>
            <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Category</label>
            <select value={newNugget.category} onChange={e => setNewNugget(p => ({ ...p, category: e.target.value }))}>
              {Object.entries(CATS).map(([k, c]) => <option key={k} value={k}>{c.icon} {c.label}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Priority</label>
            <select value={newNugget.importance} onChange={e => setNewNugget(p => ({ ...p, importance: e.target.value }))}>
              <option value="high">⚡ High — Always inject into Claude</option>
              <option value="normal">Normal</option>
            </select>
          </div>
        </div>
        <button className="btn btn-pri" onClick={addNugget} disabled={!newNugget.text.trim()}>Save Knowledge</button>
      </div>
    </div>
  )

  // ── CATEGORY VIEW ─────────────────────────────────────────────────
  const cat = CATS[activeCategory]
  const high = nuggets.filter(n => n.importance === 'high')
  const normal = nuggets.filter(n => n.importance !== 'high')

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <button className="btn btn-sm" onClick={() => { setView('dashboard'); setNuggets([]) }}>← All Categories</button>
        <span style={{ fontSize: 20 }}>{cat?.icon}</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{cat?.label}</div>
          <div style={{ fontSize: 11, color: 'var(--t3)' }}>{nuggets.length} nuggets · {high.length} high priority</div>
        </div>
        <button onClick={() => setView('add')} className="btn btn-sm btn-pri">+ Add</button>
      </div>

      {nuggets.length === 0 && (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>{cat?.icon}</div>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>No nuggets yet in {cat?.label}</div>
          <div style={{ fontSize: 12, color: 'var(--t2)', marginBottom: 16 }}>{cat?.desc}</div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <button onClick={processAll} className="btn btn-pri btn-sm">⚡ Process Chats</button>
            <button onClick={() => setView('add')} className="btn btn-sm">+ Add Manually</button>
          </div>
        </div>
      )}

      {high.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--red)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <span>⚡ HIGH PRIORITY — Always injected into Claude</span>
            <div style={{ flex: 1, height: 1, background: '#ef444430' }}></div>
            <span style={{ color: 'var(--t3)' }}>{high.length}</span>
          </div>
          {high.map(n => <NuggetCard key={n.id} n={n} cat={cat} onDelete={deleteNugget} onEdit={setEditingNugget} editing={editingNugget?.id === n.id} onSave={saveNugget} cats={CATS} />)}
        </div>
      )}

      {normal.length > 0 && (
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--t3)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <span>NORMAL</span>
            <div style={{ flex: 1, height: 1, background: 'var(--b)' }}></div>
            <span>{normal.length}</span>
          </div>
          {normal.map(n => <NuggetCard key={n.id} n={n} cat={cat} onDelete={deleteNugget} onEdit={setEditingNugget} editing={editingNugget?.id === n.id} onSave={saveNugget} cats={CATS} />)}
        </div>
      )}
    </div>
  )
}

function NuggetCard({ n, cat, onDelete, onEdit, editing, onSave, cats }: any) {
  const [text, setText]         = useState(n.text)
  const [category, setCategory] = useState(n.category)
  const [importance, setImp]    = useState(n.importance)

  if (editing) return (
    <div className="card" style={{ marginBottom: 6, borderColor: 'var(--acc)' }}>
      <textarea rows={3} value={text} onChange={e => setText(e.target.value)}
        style={{ marginBottom: 8, fontSize: 12, lineHeight: 1.7 }} />
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <select value={category} onChange={e => setCategory(e.target.value)} style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}>
          {Object.entries(cats).map(([k, c]: any) => <option key={k} value={k}>{c.icon} {c.label}</option>)}
        </select>
        <select value={importance} onChange={e => setImp(e.target.value)} style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}>
          <option value="high">⚡ High Priority</option>
          <option value="normal">Normal</option>
        </select>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn btn-pri btn-sm" onClick={() => onSave(n.id, text, category, importance)}>Save</button>
        <button className="btn btn-sm" onClick={() => onEdit(null)}>Cancel</button>
      </div>
    </div>
  )

  return (
    <div className="card" style={{ marginBottom: 6, borderLeft: `3px solid ${n.importance === 'high' ? 'var(--red)' : (cat?.color || 'var(--acc)')}40` }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 12, lineHeight: 1.7, marginBottom: 4 }}>{n.text}</div>
          <div style={{ fontSize: 10, color: 'var(--t3)', display: 'flex', gap: 8 }}>
            {n.importance === 'high' && <span style={{ color: 'var(--red)', fontWeight: 700 }}>⚡ High</span>}
            {n.source && <span>{n.source === 'manual' ? '✏️ Manual' : n.source === 'user' ? '👤 You said' : '◆ Claude said'}</span>}
            {n.chat_title && <span style={{ color: 'var(--t3)' }}>from: {n.chat_title.slice(0, 50)}</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          <button onClick={() => onEdit(n)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--t3)', fontSize: 12, padding: '2px 4px' }}>✏️</button>
          <button onClick={() => onDelete(n.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--t3)', fontSize: 12, padding: '2px 4px' }}>🗑️</button>
        </div>
      </div>
    </div>
  )
}
