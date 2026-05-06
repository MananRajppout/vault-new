'use client'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

type Rule = { id: string; title: string; content: string; scope: string; priority: number; always_inject: boolean; active: boolean }
type Finding = { id: string; type: string; title: string; message: string; repo?: string; source?: string; url?: string; created_at: string }
type Tab = 'rules' | 'scanner' | 'context' | 'chat'

const TYPE_COLOR: Record<string, string> = {
  error: '#ef4444', warning: '#f59e0b', info: '#4f6ef7',
  ai_news: '#a855f7', success: '#22c55e'
}
const TYPE_ICON: Record<string, string> = {
  error: '🔴', warning: '🟡', info: '🔵', ai_news: '🤖', success: '🟢'
}

export default function IntelligencePage() {
  const [tab, setTab] = useState<Tab>('rules')

  // Rules state
  const [rules, setRules]       = useState<Rule[]>([])
  const [showNewRule, setShowNewRule] = useState(false)
  const [ruleForm, setRuleForm] = useState({ title: '', content: '', scope: 'global', priority: 50 })
  const [savingRule, setSavingRule] = useState(false)
  const [editingRule, setEditingRule] = useState<Rule | null>(null)

  // Scanner state
  const [findings, setFindings] = useState<Finding[]>([])
  const [scanStatus, setScanStatus] = useState<any>(null)
  const [scanning, setScanning]   = useState(false)

  // Context state
  const [repos, setRepos]     = useState<any[]>([])
  const [snapRepo, setSnapRepo] = useState('')
  const [snapshot, setSnapshot] = useState('')
  const [buildingSnap, setBuildingSnap] = useState(false)

  // Rules + context chat
  const [chatMsgs, setChatMsgs] = useState<any[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatRepo, setChatRepo]   = useState('')
  const [sendingChat, setSendingChat] = useState(false)
  const [systemPreview, setSystemPreview] = useState('')

  useEffect(() => {
    loadRules()
    api('GET', '/api/repos').then(r => { if (r.ok) setRepos(r.data) })
    if (tab === 'scanner') loadScanner()
  }, [])

  useEffect(() => {
    if (tab === 'scanner') loadScanner()
    if (tab === 'chat') loadSystemPreview()
  }, [tab])

  // ── RULES ─────────────────────────────────────────────────────────
  async function loadRules() {
    const r = await api('GET', '/api/rules')
    if (r.ok) setRules(r.data)
  }

  async function saveRule() {
    if (!ruleForm.title || !ruleForm.content) return
    setSavingRule(true)
    if (editingRule) {
      await api('PATCH', `/api/rules/${editingRule.id}`, ruleForm)
    } else {
      await api('POST', '/api/rules', ruleForm)
    }
    setSavingRule(false)
    setShowNewRule(false)
    setEditingRule(null)
    setRuleForm({ title: '', content: '', scope: 'global', priority: 50 })
    loadRules()
  }

  async function toggleRule(rule: Rule) {
    await api('PATCH', `/api/rules/${rule.id}`, { active: !rule.active })
    setRules(p => p.map(r => r.id === rule.id ? { ...r, active: !r.active } : r))
  }

  async function deleteRule(id: string) {
    if (!confirm('Delete this rule?')) return
    await api('DELETE', `/api/rules/${id}`)
    setRules(p => p.filter(r => r.id !== id))
  }

  function startEdit(rule: Rule) {
    setEditingRule(rule)
    setRuleForm({ title: rule.title, content: rule.content, scope: rule.scope, priority: rule.priority })
    setShowNewRule(true)
  }

  const STARTER_RULES = [
    { title: 'Always use POM Design System', content: 'Background: #fefdf5. Accent green: #2d7a4f. Fonts: Nunito body, Playfair Display headings, JetBrains Mono code. Never change these colors or fonts.', scope: 'global' },
    { title: 'Rule 1 — Working Frontend', content: 'Every response must include a working, runnable frontend. No broken code. No placeholders. Test before delivering.', scope: 'global' },
    { title: 'Rule 6 — Node.js + React Stack', content: 'All programs use Node.js + React. All programs read/write via Core API only. Always include Ctrl+K, WebSocket, OAuth 2.0.', scope: 'global' },
    { title: 'Zero Fake Data (Rule 26)', content: 'Never use hardcoded demo numbers presented as real. If a feature has no backend, label it NOT BUILT YET.', scope: 'global' },
    { title: 'Rule 8 — 17 Required Features', content: 'Every program must have: SSO login, onboarding, domain setup, settings (5 tabs), Terms/Privacy, Help/shortcuts, logout, Ctrl+K, Privacy/Blur, mobile view, lazy loading, WebSocket, push notifications, activity log, CSV/PDF export, rate limit UI, dark/light toggle.', scope: 'global' },
    { title: 'One Chat Per Program', content: 'Never mix programs in one chat. Each chat is for one program only. Start new chat for each new program.', scope: 'global' },
  ]

  async function addStarterRule(rule: any) {
    await api('POST', '/api/rules', { ...rule, priority: 50, always_inject: true })
    loadRules()
  }

  // ── SCANNER ───────────────────────────────────────────────────────
  async function loadScanner() {
    const [fr, sr] = await Promise.all([
      api('GET', '/api/scanner/findings'),
      api('GET', '/api/scanner/status')
    ])
    if (fr.ok) setFindings(fr.data)
    if (sr.ok) setScanStatus(sr.data)
  }

  async function runScan() {
    setScanning(true)
    await api('POST', '/api/scanner/run', {})
    setTimeout(async () => {
      await loadScanner()
      setScanning(false)
    }, 4000)
  }

  async function dismissFinding(id: string) {
    await api('DELETE', `/api/scanner/findings/${id}`)
    setFindings(p => p.filter(f => f.id !== id))
  }

  // ── CONTEXT SNAPSHOT ─────────────────────────────────────────────
  async function buildSnapshot() {
    if (!snapRepo) return
    setBuildingSnap(true)
    // Build snapshot from DB data
    const [commitsR, notesR, tasksR] = await Promise.all([
      api('GET', `/api/log/${snapRepo}`),
      api('GET', `/api/notes?repo=${encodeURIComponent(snapRepo)}`),
      api('GET', '/api/multimodel/tasks')
    ])
    const commits  = commitsR.ok  ? (commitsR.data.commits || []).slice(0, 10) : []
    const notes    = notesR.ok    ? notesR.data.slice(0, 5) : []
    const tasks    = tasksR.ok    ? tasksR.data.filter((t: any) => t.repo === snapRepo).slice(0, 5) : []
    const snap = [
      `# Context Snapshot — ${snapRepo}`,
      `Generated: ${new Date().toLocaleString()}`,
      '',
      '## Recent Commits',
      commits.length ? commits.map((c: any) => `- ${c.message} by ${c.author} (${c.status || 'approved'})`).join('\n') : 'No commits yet',
      '',
      '## Documentation Status',
      notes.length ? notes.map((n: any) => `- ${n.type}: ${n.title}`).join('\n') : 'No docs yet',
      '',
      '## Open AI Tasks',
      tasks.filter((t: any) => t.status !== 'completed').length
        ? tasks.filter((t: any) => t.status !== 'completed').map((t: any) => `- [${t.status}] ${t.instruction.slice(0, 80)}`).join('\n')
        : 'No open tasks'
    ].join('\n')
    setSnapshot(snap)
    // Save to DB
    await api('POST', '/api/rules/chat-with-rules', {
      messages: [{ role: 'user', content: 'Acknowledge this context snapshot: ' + snap.slice(0, 500) }],
      repo: snapRepo
    })
    setBuildingSnap(false)
  }

  // ── RULES CHAT ────────────────────────────────────────────────────
  async function loadSystemPreview() {
    const r = await api('GET', `/api/rules/system-prompt?repo=${encodeURIComponent(chatRepo)}`)
    if (r.ok) setSystemPreview(r.data.system_prompt)
  }

  async function sendRulesChat() {
    if (!chatInput.trim() || sendingChat) return
    const text = chatInput; setChatInput(''); setSendingChat(true)
    setChatMsgs(p => [...p, { role: 'user', content: text }])

    const history = [...chatMsgs, { role: 'user', content: text }].map(m => ({ role: m.role, content: m.content }))
    const r = await api('POST', '/api/rules/chat-with-rules', {
      messages: history,
      repo: chatRepo || undefined
    })

    if (r.ok) {
      setChatMsgs(p => [...p, {
        role: 'assistant',
        content: r.data.reply,
        rules_count: r.data.rules_injected
      }])
    } else {
      setChatMsgs(p => [...p, { role: 'assistant', content: '❌ ' + r.data.error }])
    }
    setSendingChat(false)
  }

  const activeRules = rules.filter(r => r.active)

  return (
    <div style={{ height: 'calc(100vh - 86px)', display: 'flex', flexDirection: 'column', margin: -14 }}>

      {/* Tab bar */}
      <div style={{ display: 'flex', background: 'var(--bg2)', borderBottom: '1px solid var(--b)', padding: '0 14px', flexShrink: 0 }}>
        {([
          ['rules',     '📋 Rules Engine',       activeRules.length ? `${activeRules.length} active` : ''],
          ['scanner',   '🔍 Auto Scanner',        findings.length ? `${findings.length} findings` : ''],
          ['context',   '🧠 Context Snapshots',   ''],
          ['chat',      '💬 Chat + Rules',        ''],
        ] as [Tab, string, string][]).map(([t, label, badge]) => (
          <button key={t} onClick={() => setTab(t)} style={{
            padding: '10px 14px', background: 'none', border: 'none',
            borderBottom: tab === t ? '2px solid var(--acc)' : '2px solid transparent',
            color: tab === t ? 'var(--a2)' : 'var(--t3)',
            cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit',
            display: 'flex', alignItems: 'center', gap: 6
          }}>
            {label}
            {badge && <span style={{ fontSize: 9, background: 'var(--acc)', color: '#fff', borderRadius: 99, padding: '1px 5px' }}>{badge}</span>}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>

        {/* ── RULES TAB ── */}
        {tab === 'rules' && (
          <div>
            <div style={{ background: '#4f6ef710', border: '1px solid #4f6ef730', borderRadius: 10, padding: 14, marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--a2)', marginBottom: 6 }}>📋 Rules Engine — Fix Claude's Forgetting</div>
              <div style={{ fontSize: 12, color: 'var(--t2)', lineHeight: 1.8 }}>
                Every rule here is <strong>automatically injected</strong> as a system prompt into every Claude call from POM Vault.
                Claude never starts a conversation without your rules. No more reminding it every session.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
              <button className="btn btn-pri" onClick={() => { setShowNewRule(!showNewRule); setEditingRule(null); setRuleForm({ title: '', content: '', scope: 'global', priority: 50 }) }}>
                + Add Rule
              </button>
              <button className="btn btn-sm" onClick={() => {
                if (confirm('Load all 6 standard POM rules?')) {
                  STARTER_RULES.forEach(r => addStarterRule(r))
                }
              }}>⚡ Load POM Rules</button>
              <span style={{ fontSize: 11, color: 'var(--t3)', alignSelf: 'center', marginLeft: 'auto' }}>
                {activeRules.length} active rules → injected into every AI call
              </span>
            </div>

            {/* New/edit rule form */}
            {showNewRule && (
              <div className="card" style={{ marginBottom: 14, borderColor: 'var(--acc)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 12 }}>{editingRule ? 'Edit Rule' : 'New Rule'}</div>
                <div style={{ marginBottom: 10 }}>
                  <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Rule Title</label>
                  <input value={ruleForm.title} onChange={e => setRuleForm(p => ({ ...p, title: e.target.value }))}
                    placeholder="e.g. Always use POM design system" />
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Rule Content (what Claude must always do/remember)</label>
                  <textarea rows={5} value={ruleForm.content} onChange={e => setRuleForm(p => ({ ...p, content: e.target.value }))}
                    placeholder="Describe the rule clearly. This exact text gets injected into Claude's system prompt every time." style={{ lineHeight: 1.7 }} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
                  <div>
                    <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Scope</label>
                    <select value={ruleForm.scope} onChange={e => setRuleForm(p => ({ ...p, scope: e.target.value }))}>
                      <option value="global">Global (all chats)</option>
                      {repos.map(r => <option key={r.name} value={r.name}>{r.name} only</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Priority (lower = more important)</label>
                    <input type="number" min={1} max={100} value={ruleForm.priority} onChange={e => setRuleForm(p => ({ ...p, priority: parseInt(e.target.value) }))} />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-pri" onClick={saveRule} disabled={savingRule}>{savingRule ? 'Saving...' : 'Save Rule'}</button>
                  <button className="btn" onClick={() => { setShowNewRule(false); setEditingRule(null) }}>Cancel</button>
                </div>
              </div>
            )}

            {/* Starter rules suggestions */}
            {rules.length === 0 && !showNewRule && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, color: 'var(--t3)', marginBottom: 8 }}>Quick start — add these standard POM rules:</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {STARTER_RULES.map((r, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--bg3)', borderRadius: 8, border: '1px solid var(--b)' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>{r.title}</div>
                        <div style={{ fontSize: 10, color: 'var(--t3)' }}>{r.content.slice(0, 80)}...</div>
                      </div>
                      <button className="btn btn-grn btn-sm" onClick={() => addStarterRule(r)}>+ Add</button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Rules list */}
            {rules.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {rules.map(rule => (
                  <div key={rule.id} className="card" style={{
                    borderLeft: `3px solid ${rule.active ? 'var(--grn)' : 'var(--t3)'}`,
                    opacity: rule.active ? 1 : 0.6
                  }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                          <span style={{ fontSize: 12, fontWeight: 700 }}>{rule.title}</span>
                          <span style={{ fontSize: 9, padding: '1px 7px', borderRadius: 99, background: 'var(--bg3)', color: 'var(--t3)', border: '1px solid var(--b)' }}>{rule.scope}</span>
                          <span style={{ fontSize: 9, color: 'var(--t3)' }}>P{rule.priority}</span>
                          {rule.active && <span style={{ fontSize: 9, color: 'var(--grn)' }}>● ACTIVE</span>}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--t2)', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>{rule.content}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                        <button onClick={() => toggleRule(rule)} className={`btn btn-sm ${rule.active ? 'btn-grn' : ''}`} style={{ fontSize: 10 }}>
                          {rule.active ? '● On' : '○ Off'}
                        </button>
                        <button onClick={() => startEdit(rule)} className="btn btn-sm" style={{ fontSize: 10 }}>Edit</button>
                        <button onClick={() => deleteRule(rule.id)} className="btn btn-red btn-sm" style={{ fontSize: 10 }}>✕</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── SCANNER TAB ── */}
        {tab === 'scanner' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 2 }}>🔍 Auto Scanner</div>
                <div style={{ fontSize: 11, color: 'var(--t2)' }}>
                  Scans all repos, checks for issues, and monitors AI news — without you asking.
                  {scanStatus?.last_run && <span style={{ color: 'var(--t3)' }}> Last run: {new Date(scanStatus.last_run.created_at).toLocaleString()}</span>}
                </div>
              </div>
              <button onClick={runScan} disabled={scanning} className="btn btn-pri">
                {scanning ? '⏳ Scanning...' : '▶ Run Scan Now'}
              </button>
              <button onClick={loadScanner} className="btn btn-sm">↻</button>
            </div>

            {findings.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: 40 }}>
                <div style={{ fontSize: 40, marginBottom: 12 }}>🔍</div>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>No findings yet</div>
                <div style={{ fontSize: 12, color: 'var(--t2)', marginBottom: 16 }}>Run a scan to check all repos, tasks, and AI news</div>
                <button onClick={runScan} className="btn btn-pri">▶ Run First Scan</button>
              </div>
            ) : (
              <div>
                {/* Group by type */}
                {['error','warning','ai_news','info'].map(type => {
                  const typeFindings = findings.filter(f => f.type === type)
                  if (!typeFindings.length) return null
                  return (
                    <div key={type} style={{ marginBottom: 16 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                        <span>{TYPE_ICON[type]}</span>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--t2)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
                          {type === 'ai_news' ? 'AI News' : type}
                        </span>
                        <div style={{ flex: 1, height: 1, background: 'var(--b)' }} />
                        <span style={{ fontSize: 10, color: 'var(--t3)' }}>{typeFindings.length}</span>
                      </div>
                      {typeFindings.map(f => (
                        <div key={f.id} className="card" style={{ marginBottom: 6, borderLeft: `3px solid ${TYPE_COLOR[f.type] || '#7c8296'}` }}>
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 3 }}>{f.title}</div>
                              <div style={{ fontSize: 11, color: 'var(--t2)', lineHeight: 1.6 }}>{f.message}</div>
                              <div style={{ display: 'flex', gap: 8, marginTop: 4, fontSize: 10, color: 'var(--t3)' }}>
                                {f.repo && <span>📦 {f.repo}</span>}
                                {f.source && <span>📡 {f.source}</span>}
                                {f.url && <a href={f.url} target="_blank" rel="noopener" style={{ color: 'var(--a2)' }}>↗ Open</a>}
                                <span>{new Date(f.created_at).toLocaleString()}</span>
                              </div>
                            </div>
                            <button onClick={() => dismissFinding(f.id)} style={{ background: 'none', border: 'none', color: 'var(--t3)', cursor: 'pointer', fontSize: 14, flexShrink: 0 }}>✕</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* ── CONTEXT SNAPSHOTS TAB ── */}
        {tab === 'context' && (
          <div>
            <div style={{ background: '#a855f710', border: '1px solid #a855f730', borderRadius: 10, padding: 14, marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#a855f7', marginBottom: 6 }}>🧠 Context Snapshots — Fix Cross-Session Forgetting</div>
              <div style={{ fontSize: 12, color: 'var(--t2)', lineHeight: 1.8 }}>
                Build a snapshot of exactly what's been done in each repo — commits, docs, tasks.
                Paste this into any new Claude conversation and it instantly knows everything.
                No more repeating yourself every session.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 14, alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Select Repo</label>
                <select value={snapRepo} onChange={e => setSnapRepo(e.target.value)}>
                  <option value="">Pick a repo...</option>
                  {repos.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                </select>
              </div>
              <button onClick={buildSnapshot} disabled={!snapRepo || buildingSnap} className="btn btn-pri">
                {buildingSnap ? '⏳ Building...' : '🧠 Build Snapshot'}
              </button>
            </div>

            {snapshot ? (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, flex: 1 }}>Snapshot for {snapRepo}</span>
                  <button onClick={() => navigator.clipboard.writeText(snapshot)} className="btn btn-grn btn-sm">📋 Copy</button>
                  <button onClick={() => navigator.clipboard.writeText(
                    '**READ THIS FIRST — Project Context:**\n\n' + snapshot + '\n\n**Now help me with:**'
                  )} className="btn btn-sm">📋 Copy as Claude Prompt</button>
                </div>
                <pre style={{
                  background: 'var(--bg3)', border: '1px solid var(--b)', borderRadius: 8,
                  padding: 16, fontFamily: 'monospace', fontSize: 12, lineHeight: 1.7,
                  whiteSpace: 'pre-wrap', color: 'var(--t)', overflowY: 'auto', maxHeight: 500
                }}>{snapshot}</pre>
                <div style={{ marginTop: 10, padding: 12, background: '#22c55e10', border: '1px solid #22c55e30', borderRadius: 8, fontSize: 12, color: 'var(--t2)', lineHeight: 1.8 }}>
                  <strong style={{ color: 'var(--grn)' }}>How to use this:</strong><br />
                  1. Click "Copy as Claude Prompt"<br />
                  2. Open a new claude.ai conversation<br />
                  3. Paste it as your FIRST message<br />
                  4. Claude now has full context — no explaining needed
                </div>
              </div>
            ) : (
              <div className="card" style={{ textAlign: 'center', padding: 40 }}>
                <div style={{ fontSize: 40, marginBottom: 12 }}>🧠</div>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>No snapshot yet</div>
                <div style={{ fontSize: 12, color: 'var(--t2)' }}>Select a repo and click Build Snapshot</div>
              </div>
            )}
          </div>
        )}

        {/* ── CHAT + RULES TAB ── */}
        {tab === 'chat' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ background: '#22c55e10', border: '1px solid #22c55e30', borderRadius: 8, padding: 12, marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--grn)', marginBottom: 4 }}>
                ✅ {activeRules.length} rules automatically injected into this chat
              </div>
              <div style={{ fontSize: 11, color: 'var(--t2)' }}>
                Claude cannot ignore these rules. They are in its system prompt, not the conversation.
              </div>
              {systemPreview && (
                <details style={{ marginTop: 8 }}>
                  <summary style={{ fontSize: 11, color: 'var(--t3)', cursor: 'pointer' }}>Preview injected system prompt</summary>
                  <pre style={{ fontSize: 10, color: 'var(--t3)', marginTop: 6, whiteSpace: 'pre-wrap', background: 'var(--bg3)', padding: 8, borderRadius: 6 }}>{systemPreview}</pre>
                </details>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Project context (optional)</label>
                <select value={chatRepo} onChange={e => { setChatRepo(e.target.value); loadSystemPreview() }}>
                  <option value="">No project</option>
                  {repos.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                </select>
              </div>
              <button onClick={() => setChatMsgs([])} className="btn btn-sm" style={{ alignSelf: 'flex-end' }}>Clear Chat</button>
            </div>

            {/* Messages */}
            <div style={{ flex: 1, overflowY: 'auto', marginBottom: 10, minHeight: 200 }}>
              {chatMsgs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 32, color: 'var(--t3)' }}>
                  <div style={{ fontSize: 32, marginBottom: 8 }}>💬</div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Chat with Claude — rules always enforced</div>
                  <div style={{ fontSize: 11 }}>Your {activeRules.length} rules are locked into every response</div>
                </div>
              ) : chatMsgs.map((m, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start', padding: '5px 0', gap: 8 }}>
                  {m.role !== 'user' && (
                    <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#d9770620', border: '1px solid #d9770640', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706', fontSize: 13, fontWeight: 700, flexShrink: 0, marginTop: 4 }}>◆</div>
                  )}
                  <div style={{ maxWidth: '82%' }}>
                    {m.role !== 'user' && m.rules_count !== undefined && (
                      <div style={{ fontSize: 9, color: 'var(--t3)', marginBottom: 3 }}>Claude · {m.rules_count} rules enforced</div>
                    )}
                    <div style={{
                      background: m.role === 'user' ? 'var(--acc)' : 'var(--bg3)',
                      color: m.role === 'user' ? '#fff' : 'var(--t)',
                      border: m.role === 'user' ? 'none' : '1px solid var(--b)',
                      borderRadius: m.role === 'user' ? '18px 18px 4px 18px' : '4px 18px 18px 18px',
                      padding: '10px 14px', fontSize: 13, lineHeight: 1.7,
                      wordBreak: 'break-word', whiteSpace: 'pre-wrap'
                    }}>{m.content}</div>
                  </div>
                </div>
              ))}
              {sendingChat && (
                <div style={{ display: 'flex', padding: '5px 0', gap: 8 }}>
                  <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#d9770620', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706', fontSize: 13, fontWeight: 700 }}>◆</div>
                  <div style={{ background: 'var(--bg3)', border: '1px solid var(--b)', borderRadius: '4px 18px 18px 18px', padding: '12px 16px', display: 'flex', gap: 4 }}>
                    {[0,150,300].map(d => <span key={d} style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--t3)', animation: `blink 1s ${d}ms infinite`, display: 'inline-block' }} />)}
                  </div>
                </div>
              )}
            </div>

            {/* Input */}
            <div style={{ display: 'flex', gap: 8 }}>
              <textarea rows={2} value={chatInput} onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendRulesChat() } }}
                placeholder="Ask Claude anything — your rules are always enforced (Ctrl+Enter to send)"
                style={{ flex: 1, resize: 'none', padding: '8px 10px', fontSize: 13, fontFamily: 'inherit' }} />
              <button onClick={sendRulesChat} disabled={sendingChat || !chatInput.trim()} className="btn btn-pri" style={{ alignSelf: 'flex-end' }}>↑</button>
            </div>
          </div>
        )}

      </div>
    </div>
  )
}
