'use client'
import { useEffect, useState, useRef } from 'react'
import { api } from '@/lib/api'

// ── TYPES ─────────────────────────────────────────────────────────────
type Model = { id: string; name: string; provider: string; available: boolean; icon: string; color: string }
type Message = { role: 'user' | 'assistant'; content: string; model?: string; provider?: string; ts: string }
type Task = { id: string; instruction: string; status: string; result?: string; model: string; created_at: string; completed_at?: string }
type Tab = 'chat' | 'autocomplete' | 'diff' | 'tasks'

const PROVIDER_COLORS: Record<string, string> = {
  claude: '#d97706', openai: '#10a37f', gemini: '#4285f4'
}
const PROVIDER_ICONS: Record<string, string> = {
  claude: '◆', openai: '⬡', gemini: '✦'
}

export default function StudioPage() {
  const [tab, setTab]           = useState<Tab>('chat')
  const [models, setModels]     = useState<Model[]>([])
  const [selectedModel, setSelectedModel] = useState('claude-sonnet-4-20250514')
  const [msgs, setMsgs]         = useState<Message[]>([])
  const [input, setInput]       = useState('')
  const [sending, setSending]   = useState(false)
  const [systemPrompt, setSystemPrompt] = useState('')
  const msgsEndRef = useRef<HTMLDivElement>(null)

  // Autocomplete state
  const [acCode, setAcCode]     = useState('')
  const [acLang, setAcLang]     = useState('javascript')
  const [acSuggestion, setAcSuggestion] = useState('')
  const [acLoading, setAcLoading] = useState(false)
  const acTimer = useRef<any>(null)

  // Diff state
  const [diffOld, setDiffOld]   = useState('')
  const [diffNew, setDiffNew]   = useState('')
  const [diffResult, setDiffResult] = useState<any[]>([])

  // Tasks state
  const [tasks, setTasks]       = useState<Task[]>([])
  const [taskInstr, setTaskInstr] = useState('')
  const [taskRepo, setTaskRepo] = useState('')
  const [taskModel, setTaskModel] = useState('claude-sonnet-4-20250514')
  const [taskType, setTaskType] = useState('general')
  const [creatingTask, setCreatingTask] = useState(false)
  const [expandedTask, setExpandedTask] = useState<string | null>(null)

  useEffect(() => {
    api('GET', '/api/multimodel/models').then(r => {
      if (r.ok) setModels(r.data)
    })
  }, [])

  useEffect(() => {
    if (tab === 'tasks') loadTasks()
  }, [tab])

  useEffect(() => {
    msgsEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [msgs])

  // ── MULTI-MODEL CHAT ──────────────────────────────────────────────
  const activeModel = models.find(m => m.id === selectedModel)

  async function sendMessage() {
    if (!input.trim() || sending) return
    const text = input; setInput(''); setSending(true)

    const userMsg: Message = { role: 'user', content: text, ts: new Date().toISOString() }
    setMsgs(p => [...p, userMsg])

    const history = [...msgs, userMsg].map(m => ({ role: m.role, content: m.content }))

    const r = await api('POST', '/api/multimodel/chat', {
      messages: history,
      model: selectedModel,
      system: systemPrompt || undefined
    })

    if (r.ok) {
      setMsgs(p => [...p, {
        role: 'assistant',
        content: r.data.text,
        model: r.data.model,
        provider: r.data.provider,
        ts: new Date().toISOString()
      }])
    } else {
      setMsgs(p => [...p, {
        role: 'assistant',
        content: '❌ Error: ' + r.data.error,
        provider: 'error',
        ts: new Date().toISOString()
      }])
    }
    setSending(false)
  }

  // ── AUTOCOMPLETE ──────────────────────────────────────────────────
  function onCodeChange(val: string) {
    setAcCode(val)
    setAcSuggestion('')
    clearTimeout(acTimer.current)
    if (val.trim().length < 10) return
    // Debounce 800ms — only trigger after user stops typing
    acTimer.current = setTimeout(async () => {
      setAcLoading(true)
      const r = await api('POST', '/api/multimodel/autocomplete', {
        text: val,
        language: acLang
      })
      if (r.ok) setAcSuggestion(r.data.completion || '')
      setAcLoading(false)
    }, 800)
  }

  function acceptSuggestion() {
    setAcCode(p => p + acSuggestion)
    setAcSuggestion('')
  }

  // ── VISUAL DIFF ───────────────────────────────────────────────────
  function computeDiff() {
    const oldLines = diffOld.split('\n')
    const newLines = diffNew.split('\n')
    const result: any[] = []
    const maxLen = Math.max(oldLines.length, newLines.length)

    for (let i = 0; i < maxLen; i++) {
      const o = oldLines[i]
      const n = newLines[i]
      if (o === undefined) result.push({ type: 'added',   old: '',  new: n,  line: i+1 })
      else if (n === undefined) result.push({ type: 'removed', old: o,  new: '',  line: i+1 })
      else if (o !== n)   result.push({ type: 'changed', old: o,  new: n,  line: i+1 })
      else               result.push({ type: 'same',    old: o,  new: n,  line: i+1 })
    }
    setDiffResult(result)
  }

  function acceptLine(i: number) {
    const newLines = diffOld.split('\n')
    newLines[i] = diffResult[i].new
    setDiffOld(newLines.join('\n'))
    setDiffResult(p => p.map((r, ri) => ri === i ? { ...r, type: 'same', old: r.new } : r))
  }

  function rejectLine(i: number) {
    setDiffResult(p => p.map((r, ri) => ri === i ? { ...r, type: 'same', new: r.old } : r))
  }

  function acceptAll() {
    setDiffOld(diffNew)
    setDiffResult(p => p.map(r => ({ ...r, type: 'same', old: r.new })))
  }

  function rejectAll() {
    setDiffNew(diffOld)
    setDiffResult(p => p.map(r => ({ ...r, type: 'same', new: r.old })))
  }

  // ── BACKGROUND TASKS ──────────────────────────────────────────────
  async function loadTasks() {
    const r = await api('GET', '/api/multimodel/tasks')
    if (r.ok) setTasks(r.data)
  }

  async function createTask() {
    if (!taskInstr.trim()) return
    setCreatingTask(true)
    const r = await api('POST', '/api/multimodel/task', {
      instruction: taskInstr,
      repo: taskRepo || undefined,
      model: taskModel,
      type: taskType
    })
    if (r.ok) {
      setTaskInstr('')
      setTasks(p => [{ ...r.data, instruction: taskInstr, status: 'queued', model: taskModel, created_at: new Date().toISOString() }, ...p])
      // Poll for completion
      pollTask(r.data.task_id)
    }
    setCreatingTask(false)
  }

  async function pollTask(taskId: string) {
    const interval = setInterval(async () => {
      const r = await api('GET', `/api/multimodel/tasks/${taskId}`)
      if (r.ok) {
        setTasks(p => p.map(t => t.id === taskId ? r.data : t))
        if (r.data.status === 'completed' || r.data.status === 'failed') {
          clearInterval(interval)
        }
      }
    }, 3000)
  }

  const statusColor: Record<string, string> = {
    queued: '#f59e0b', running: '#4f6ef7', completed: '#22c55e', failed: '#ef4444'
  }

  // ── RENDER ────────────────────────────────────────────────────────
  return (
    <div style={{ height: 'calc(100vh - 86px)', display: 'flex', flexDirection: 'column', margin: -14 }}>

      {/* Tab bar */}
      <div style={{ display: 'flex', background: 'var(--bg2)', borderBottom: '1px solid var(--b)', padding: '0 14px', flexShrink: 0 }}>
        {([
          ['chat',        '🤖 Multi-Model Chat'],
          ['autocomplete','⚡ Autocomplete'],
          ['diff',        '🔴🟢 Visual Diff'],
          ['tasks',       '⏳ Background Tasks'],
        ] as [Tab, string][]).map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)} style={{
            padding: '10px 16px', background: 'none', border: 'none',
            borderBottom: tab === t ? '2px solid var(--acc)' : '2px solid transparent',
            color: tab === t ? 'var(--a2)' : 'var(--t3)',
            cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit'
          }}>{label}</button>
        ))}
      </div>

      {/* ── TAB: MULTI-MODEL CHAT ── */}
      {tab === 'chat' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {/* Model selector */}
          <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--b)', background: 'var(--bg2)', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: 'var(--t3)', marginRight: 4 }}>Model:</span>
            {models.map(m => (
              <button key={m.id} onClick={() => setSelectedModel(m.id)} disabled={!m.available} style={{
                padding: '4px 10px', borderRadius: 99, border: `1px solid ${selectedModel === m.id ? m.color : 'var(--b)'}`,
                background: selectedModel === m.id ? m.color + '20' : 'transparent',
                color: !m.available ? 'var(--t3)' : selectedModel === m.id ? m.color : 'var(--t2)',
                cursor: m.available ? 'pointer' : 'not-allowed', fontSize: 11, fontWeight: 600,
                fontFamily: 'inherit', opacity: m.available ? 1 : 0.4,
                display: 'flex', alignItems: 'center', gap: 4
              }}>
                <span style={{ color: m.color }}>{m.icon}</span>
                {m.name}
                {!m.available && <span style={{ fontSize: 9 }}>(no key)</span>}
              </button>
            ))}
            <button onClick={() => setMsgs([])} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--t3)', cursor: 'pointer', fontSize: 11 }}>Clear</button>
          </div>

          {/* System prompt */}
          <div style={{ padding: '6px 14px', borderBottom: '1px solid var(--b)', background: 'var(--bg3)' }}>
            <input value={systemPrompt} onChange={e => setSystemPrompt(e.target.value)}
              placeholder="System prompt (optional) — e.g. 'You are a senior React developer'"
              style={{ background: 'transparent', border: 'none', outline: 'none', fontSize: 11, color: 'var(--t2)', width: '100%' }} />
          </div>

          {/* Messages */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
            {msgs.length === 0 && (
              <div style={{ textAlign: 'center', padding: 48, color: 'var(--t3)' }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>🤖</div>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Multi-Model Chat</div>
                <div style={{ fontSize: 12 }}>Switch between Claude, GPT-4o, and Gemini mid-conversation</div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 16 }}>
                  {models.filter(m => m.available).map(m => (
                    <span key={m.id} style={{ fontSize: 10, padding: '3px 10px', borderRadius: 99, background: m.color + '20', color: m.color, border: `1px solid ${m.color}40` }}>{m.icon} {m.name}</span>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => {
              const isUser = m.role === 'user'
              const pColor = m.provider ? PROVIDER_COLORS[m.provider] || '#7c8296' : 'var(--acc)'
              const pIcon  = m.provider ? PROVIDER_ICONS[m.provider] || '?' : '?'
              return (
                <div key={i} style={{ display: 'flex', justifyContent: isUser ? 'flex-end' : 'flex-start', padding: '5px 16px', gap: 8 }}>
                  {!isUser && (
                    <div style={{ width: 28, height: 28, borderRadius: '50%', background: pColor + '20', border: `1px solid ${pColor}40`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: pColor, fontSize: 13, fontWeight: 700, flexShrink: 0, marginTop: 4 }}>{pIcon}</div>
                  )}
                  <div style={{ maxWidth: '80%' }}>
                    {!isUser && m.model && (
                      <div style={{ fontSize: 9, color: 'var(--t3)', marginBottom: 3 }}>{m.model}</div>
                    )}
                    <div style={{
                      background: isUser ? 'var(--acc)' : 'var(--bg3)',
                      color: isUser ? '#fff' : 'var(--t)',
                      border: isUser ? 'none' : '1px solid var(--b)',
                      borderRadius: isUser ? '18px 18px 4px 18px' : '4px 18px 18px 18px',
                      padding: '10px 14px', fontSize: 13, lineHeight: 1.7,
                      wordBreak: 'break-word', whiteSpace: 'pre-wrap'
                    }}>{m.content}</div>
                  </div>
                </div>
              )
            })}
            {sending && (
              <div style={{ display: 'flex', padding: '5px 16px', gap: 8, alignItems: 'center' }}>
                <div style={{ width: 28, height: 28, borderRadius: '50%', background: (activeModel?.color || '#4f6ef7') + '20', display: 'flex', alignItems: 'center', justifyContent: 'center', color: activeModel?.color || '#4f6ef7', fontSize: 13, fontWeight: 700 }}>{activeModel?.icon || '?'}</div>
                <div style={{ background: 'var(--bg3)', border: '1px solid var(--b)', borderRadius: '4px 18px 18px 18px', padding: '12px 16px', display: 'flex', gap: 4, alignItems: 'center' }}>
                  {[0,150,300].map(d => <span key={d} style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--t3)', animation: `blink 1s ${d}ms infinite`, display: 'inline-block' }} />)}
                </div>
              </div>
            )}
            <div ref={msgsEndRef} />
          </div>

          {/* Input */}
          <div style={{ padding: 10, borderTop: '1px solid var(--b)', background: 'var(--bg2)', display: 'flex', gap: 8, flexShrink: 0 }}>
            <div style={{ flex: 1, background: 'var(--bg3)', border: '1px solid var(--b)', borderRadius: 10, padding: '2px 4px', display: 'flex', alignItems: 'flex-end', gap: 6 }}>
              <textarea value={input} onChange={e => setInput(e.target.value)}
                onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendMessage() } }}
                placeholder={`Ask ${activeModel?.name || 'AI'}... (Ctrl+Enter to send)`}
                rows={2}
                style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', resize: 'none', fontSize: 13, fontFamily: 'inherit', padding: '8px 8px', color: 'var(--t)', lineHeight: 1.6 }} />
            </div>
            <button onClick={sendMessage} disabled={sending || !input.trim()} className="btn btn-pri" style={{ alignSelf: 'flex-end', padding: '8px 16px' }}>↑</button>
          </div>
        </div>
      )}

      {/* ── TAB: AUTOCOMPLETE ── */}
      {tab === 'autocomplete' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: 14 }}>
          <div style={{ background: '#4f6ef710', border: '1px solid #4f6ef730', borderRadius: 8, padding: 12, marginBottom: 12, fontSize: 12, color: 'var(--t2)', lineHeight: 1.8 }}>
            <strong style={{ color: 'var(--a2)' }}>⚡ AI Autocomplete</strong> — Type code and AI suggests what comes next. Press <kbd style={{ background: 'var(--bg3)', padding: '1px 6px', borderRadius: 4, fontSize: 11 }}>Tab</kbd> to accept, <kbd style={{ background: 'var(--bg3)', padding: '1px 6px', borderRadius: 4, fontSize: 11 }}>Esc</kbd> to dismiss.
            Triggers automatically after you stop typing for 0.8 seconds.
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 10, alignItems: 'center' }}>
            <label style={{ fontSize: 11, color: 'var(--t2)' }}>Language:</label>
            {['javascript','typescript','python','html','css','sql','bash'].map(l => (
              <button key={l} onClick={() => setAcLang(l)} style={{
                padding: '3px 10px', borderRadius: 99, border: `1px solid ${acLang === l ? 'var(--acc)' : 'var(--b)'}`,
                background: acLang === l ? '#4f6ef720' : 'transparent',
                color: acLang === l ? 'var(--a2)' : 'var(--t3)',
                cursor: 'pointer', fontSize: 10, fontFamily: 'inherit'
              }}>{l}</button>
            ))}
            {acLoading && <span style={{ fontSize: 10, color: 'var(--amb)', marginLeft: 'auto' }}>⚡ Getting suggestion...</span>}
          </div>

          <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column' }}>
            {/* Code editor */}
            <textarea
              value={acCode}
              onChange={e => onCodeChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Tab' && acSuggestion) { e.preventDefault(); acceptSuggestion() }
                if (e.key === 'Escape') setAcSuggestion('')
              }}
              placeholder={`Start typing ${acLang} code here...

Example:
function calculateTotal(items) {
  // AI will suggest the rest`}
              style={{
                flex: 1, background: '#0d1117', color: '#e2e4ed',
                border: '1px solid var(--b)', borderRadius: '8px 8px 0 0',
                fontFamily: 'monospace', fontSize: 13, lineHeight: 1.7,
                padding: 16, resize: 'none', outline: 'none'
              }}
            />
            {/* Suggestion overlay */}
            {acSuggestion && (
              <div style={{ background: '#161b24', border: '1px solid #22c55e50', borderRadius: '0 0 8px 8px', padding: 12, borderTop: 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span style={{ fontSize: 11, color: 'var(--grn)', fontWeight: 700 }}>💡 AI Suggestion</span>
                  <span style={{ fontSize: 10, color: 'var(--t3)' }}>Press Tab to accept, Esc to dismiss</span>
                  <button onClick={acceptSuggestion} className="btn btn-grn btn-sm" style={{ marginLeft: 'auto' }}>Tab — Accept</button>
                  <button onClick={() => setAcSuggestion('')} className="btn btn-sm">Esc — Dismiss</button>
                </div>
                <pre style={{ fontFamily: 'monospace', fontSize: 12, color: '#22c55e', background: '#0d1117', padding: 10, borderRadius: 6, whiteSpace: 'pre-wrap', margin: 0, lineHeight: 1.7 }}>{acSuggestion}</pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB: VISUAL DIFF ── */}
      {tab === 'diff' && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: 14 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>🔴🟢 Visual Diff</span>
            <button onClick={computeDiff} className="btn btn-pri btn-sm">Compare →</button>
            {diffResult.length > 0 && (
              <>
                <button onClick={acceptAll} className="btn btn-grn btn-sm">✅ Accept All</button>
                <button onClick={rejectAll} className="btn btn-red btn-sm">❌ Reject All</button>
                <span style={{ fontSize: 11, color: 'var(--t3)', marginLeft: 'auto' }}>
                  {diffResult.filter(r => r.type === 'added').length} added ·
                  {diffResult.filter(r => r.type === 'removed').length} removed ·
                  {diffResult.filter(r => r.type === 'changed').length} changed
                </span>
              </>
            )}
          </div>

          {diffResult.length === 0 ? (
            <div style={{ display: 'flex', gap: 10, flex: 1, overflow: 'hidden' }}>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--red)', marginBottom: 6 }}>OLD VERSION</div>
                <textarea value={diffOld} onChange={e => setDiffOld(e.target.value)}
                  placeholder="Paste the OLD version of your code here..."
                  style={{ flex: 1, background: '#1a0a0a', color: '#e2e4ed', border: '1px solid #ef444430', borderRadius: 8, fontFamily: 'monospace', fontSize: 12, padding: 12, resize: 'none', outline: 'none', lineHeight: 1.7 }} />
              </div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--grn)', marginBottom: 6 }}>NEW VERSION</div>
                <textarea value={diffNew} onChange={e => setDiffNew(e.target.value)}
                  placeholder="Paste the NEW version of your code here..."
                  style={{ flex: 1, background: '#0a1a0a', color: '#e2e4ed', border: '1px solid #22c55e30', borderRadius: 8, fontFamily: 'monospace', fontSize: 12, padding: 12, resize: 'none', outline: 'none', lineHeight: 1.7 }} />
              </div>
            </div>
          ) : (
            <div style={{ flex: 1, overflowY: 'auto', border: '1px solid var(--b)', borderRadius: 8, overflow: 'hidden' }}>
              {/* Diff header */}
              <div style={{ display: 'grid', gridTemplateColumns: '40px 1fr 80px 1fr', background: 'var(--bg2)', borderBottom: '1px solid var(--b)', fontSize: 10, fontWeight: 700, color: 'var(--t3)', textTransform: 'uppercase' }}>
                <div style={{ padding: '6px 8px' }}>#</div>
                <div style={{ padding: '6px 8px', borderLeft: '1px solid var(--b)', color: 'var(--red)' }}>Old</div>
                <div style={{ padding: '6px 8px', borderLeft: '1px solid var(--b)' }}></div>
                <div style={{ padding: '6px 8px', borderLeft: '1px solid var(--b)', color: 'var(--grn)' }}>New</div>
              </div>
              {diffResult.map((row, i) => {
                const bg = row.type === 'added' ? '#0a1a0a' : row.type === 'removed' ? '#1a0a0a' : row.type === 'changed' ? '#1a1400' : 'transparent'
                const oldColor = row.type === 'removed' ? '#ef4444' : row.type === 'changed' ? '#f59e0b' : 'var(--t2)'
                const newColor = row.type === 'added' ? '#22c55e' : row.type === 'changed' ? '#22c55e' : 'var(--t2)'
                return (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '40px 1fr 80px 1fr', background: bg, borderBottom: '1px solid #ffffff05' }}>
                    <div style={{ padding: '3px 8px', fontSize: 10, color: 'var(--t3)', fontFamily: 'monospace', borderRight: '1px solid var(--b)' }}>{row.line}</div>
                    <div style={{ padding: '3px 10px', fontFamily: 'monospace', fontSize: 12, color: oldColor, borderRight: '1px solid var(--b)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                      {row.type === 'removed' && <span style={{ color: 'var(--red)' }}>- </span>}
                      {row.old}
                    </div>
                    <div style={{ padding: '3px 4px', borderRight: '1px solid var(--b)', display: 'flex', gap: 3, alignItems: 'center', justifyContent: 'center' }}>
                      {(row.type === 'changed' || row.type === 'added' || row.type === 'removed') && (
                        <>
                          <button onClick={() => acceptLine(i)} title="Accept" style={{ background: '#22c55e20', border: '1px solid #22c55e40', borderRadius: 4, color: 'var(--grn)', cursor: 'pointer', fontSize: 10, padding: '1px 5px' }}>✓</button>
                          <button onClick={() => rejectLine(i)} title="Reject" style={{ background: '#ef444420', border: '1px solid #ef444440', borderRadius: 4, color: 'var(--red)', cursor: 'pointer', fontSize: 10, padding: '1px 5px' }}>✕</button>
                        </>
                      )}
                    </div>
                    <div style={{ padding: '3px 10px', fontFamily: 'monospace', fontSize: 12, color: newColor, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                      {row.type === 'added' && <span style={{ color: 'var(--grn)' }}>+ </span>}
                      {row.new}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── TAB: BACKGROUND TASKS ── */}
      {tab === 'tasks' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
          {/* Create task form */}
          <div className="card" style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 12 }}>⏳ New Background Task</div>
            <div style={{ fontSize: 11, color: 'var(--t2)', marginBottom: 12, lineHeight: 1.8 }}>
              Describe what you want AI to do. It runs in the background — you can close this tab and come back later for the result.
            </div>
            <div style={{ marginBottom: 10 }}>
              <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Task instruction</label>
              <textarea rows={3} value={taskInstr} onChange={e => setTaskInstr(e.target.value)}
                placeholder="e.g. Refactor the authentication module to use JWT RS256 instead of HS256. Explain every change."
                style={{ lineHeight: 1.7, fontSize: 13 }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 12 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Repo (optional)</label>
                <input value={taskRepo} onChange={e => setTaskRepo(e.target.value)} placeholder="pom-browser" />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Model</label>
                <select value={taskModel} onChange={e => setTaskModel(e.target.value)}>
                  {models.filter(m => m.available).map(m => <option key={m.id} value={m.id}>{m.icon} {m.name}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--t2)', display: 'block', marginBottom: 4 }}>Task type</label>
                <select value={taskType} onChange={e => setTaskType(e.target.value)}>
                  {['general','refactor','review','explain','document','test','debug'].map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
            </div>
            <button className="btn btn-pri" onClick={createTask} disabled={creatingTask || !taskInstr.trim()}>
              {creatingTask ? '⏳ Starting...' : '▶ Run in Background'}
            </button>
          </div>

          {/* Task list */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>Your Tasks ({tasks.length})</span>
            <button onClick={loadTasks} className="btn btn-sm">↻ Refresh</button>
          </div>

          {tasks.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: 30, color: 'var(--t3)' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>⏳</div>
              <div>No tasks yet — create one above</div>
            </div>
          ) : (
            tasks.map(task => {
              const sc = statusColor[task.status] || '#7c8296'
              const isExpanded = expandedTask === task.id
              return (
                <div key={task.id} className="card" style={{ marginBottom: 8, borderLeft: `3px solid ${sc}` }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }} onClick={() => setExpandedTask(isExpanded ? null : task.id)}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 3 }}>{task.instruction.slice(0, 100)}{task.instruction.length > 100 ? '...' : ''}</div>
                      <div style={{ fontSize: 10, color: 'var(--t3)', display: 'flex', gap: 8 }}>
                        <span>{task.model}</span>
                        <span>·</span>
                        <span>{new Date(task.created_at).toLocaleString()}</span>
                        {task.completed_at && <><span>·</span><span>Done {new Date(task.completed_at).toLocaleString()}</span></>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      {task.status === 'running' && <span style={{ fontSize: 10, color: '#4f6ef7', animation: 'blink 1s infinite' }}>⚙️ Running...</span>}
                      <span style={{ fontSize: 10, fontWeight: 700, color: sc, background: sc + '15', border: `1px solid ${sc}30`, padding: '2px 8px', borderRadius: 99 }}>{task.status}</span>
                      <span style={{ color: 'var(--t3)', fontSize: 12 }}>{isExpanded ? '▲' : '▼'}</span>
                    </div>
                  </div>
                  {isExpanded && task.status === 'completed' && task.result && (
                    <div style={{ marginTop: 12, borderTop: '1px solid var(--b)', paddingTop: 12 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--grn)', marginBottom: 8 }}>✅ Result:</div>
                      <pre style={{ fontFamily: 'inherit', fontSize: 12, color: 'var(--t)', lineHeight: 1.7, whiteSpace: 'pre-wrap', background: 'var(--bg3)', padding: 12, borderRadius: 7, maxHeight: 400, overflowY: 'auto' }}>{task.result}</pre>
                    </div>
                  )}
                  {isExpanded && task.status === 'failed' && (
                    <div style={{ marginTop: 12, borderTop: '1px solid var(--b)', paddingTop: 12, color: 'var(--red)', fontSize: 11 }}>❌ Error: {(task as any).error}</div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
