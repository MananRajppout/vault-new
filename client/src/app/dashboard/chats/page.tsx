'use client'
import { useEffect, useState, useRef } from 'react'
import { api } from '@/lib/api'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001'
const PLATFORM: Record<string, { color: string; icon: string; name: string }> = {
  claude:  { color: '#d97706', icon: '◆', name: 'Claude'  },
  chatgpt: { color: '#10a37f', icon: '⬡', name: 'ChatGPT' },
  gemini:  { color: '#4285f4', icon: '✦', name: 'Gemini'  },
  cursor:  { color: '#8b5cf6', icon: '⌥', name: 'Cursor'  },
  vault:   { color: '#4f6ef7', icon: 'V', name: 'Vault'   },
  other:   { color: '#7c8296', icon: '○', name: 'Other'   },
}

function getToken() {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem('pom_token') || ''
}

export default function ChatsPage() {
  const [chats, setChats]       = useState<any[]>([])
  const [active, setActive]     = useState<any>(null)
  const [msgs, setMsgs]         = useState<any[]>([])
  const [loading, setLoading]   = useState(true)
  const [sending, setSending]   = useState(false)
  const [input, setInput]       = useState('')
  const [showImport, setShowImport]     = useState(false)
  const [importPlatform, setImportPlatform] = useState('claude')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [importing, setImporting]       = useState(false)
  const [importMsg, setImportMsg]       = useState('')
  const [importProgress, setImportProgress] = useState(0)
  const [importStats, setImportStats]   = useState({ saved: 0, total: 0, batch: 0, batches: 0 })
  const fileInputRef = useRef<HTMLInputElement>(null)
  const msgsEndRef   = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api('GET', '/api/chats').then(r => { if (r.ok) setChats(r.data); setLoading(false) })
  }, [])

  useEffect(() => { msgsEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])

  async function openChat(c: any) {
    setActive(c)
    const r = await api('GET', `/api/chats/${c.id}`)
    if (r.ok) setMsgs(r.data.messages || [])
  }

  async function send() {
    if (!input.trim() || !active) return
    setSending(true)
    const text = input; setInput('')
    setMsgs(p => [...p, { role: 'user', content: text, created_at: new Date().toISOString() }])
    const r = await api('POST', `/api/chat/send/${active.id}`, { content: text })
    if (r.ok) setMsgs(p => [...p, { role: 'assistant', content: r.data.reply, created_at: new Date().toISOString() }])
    setSending(false)
  }

  function onFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) { setSelectedFile(file); setImportMsg(''); setImportProgress(0); setImportStats({ saved:0, total:0, batch:0, batches:0 }) }
  }

  async function doImport() {
    if (!selectedFile) { setImportMsg('❌ Please select a file first'); return }

    setImporting(true)
    setImportMsg('📖 Reading file... (large files may take a moment)')
    setImportProgress(5)

    try {
      // Step 1: Read file
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload  = e => resolve(e.target?.result as string)
        reader.onerror = () => reject(new Error('Failed to read file'))
        reader.readAsText(selectedFile)
      })

      setImportMsg('🔍 Parsing JSON...')
      setImportProgress(15)

      // Step 2: Parse
      let conversations: any[]
      try {
        const parsed = JSON.parse(text)
        conversations = Array.isArray(parsed) ? parsed : [parsed]
      } catch(e) {
        setImportMsg('❌ Invalid JSON — make sure you selected conversations.json (not another file)')
        setImporting(false)
        return
      }

      const total = conversations.length
      const BATCH_SIZE = 25 // Send 25 conversations at a time
      const batches = Math.ceil(total / BATCH_SIZE)

      setImportStats({ saved: 0, total, batch: 0, batches })
      setImportMsg(`📦 Found ${total} conversations — importing in ${batches} batches...`)
      setImportProgress(20)

      let totalSaved = 0
      let totalSkipped = 0

      // Step 3: Send in batches
      for (let i = 0; i < batches; i++) {
        const batch = conversations.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE)
        const batchNum = i + 1

        setImportMsg(`💾 Saving batch ${batchNum}/${batches} (${batch.length} conversations)...`)
        setImportStats(p => ({ ...p, batch: batchNum, saved: totalSaved }))
        setImportProgress(20 + Math.round((i / batches) * 75))

        try {
          const res = await fetch(`${API_URL}/api/import/platform`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${getToken()}`
            },
            body: JSON.stringify({
              platform: importPlatform,
              json_data: batch  // send pre-parsed array of 25
            })
          })

          const data = await res.json()
          if (res.ok) {
            totalSaved   += data.saved || 0
            totalSkipped += data.skipped || 0
          } else {
            console.warn(`Batch ${batchNum} error:`, data.error)
          }
        } catch(e: any) {
          console.warn(`Batch ${batchNum} failed:`, e.message)
        }

        // Small delay between batches to not overwhelm server
        if (i < batches - 1) await new Promise(r => setTimeout(r, 200))
      }

      setImportProgress(100)
      setImportMsg(`✅ Done! Imported ${totalSaved} conversations${totalSkipped ? ` (${totalSkipped} already existed)` : ''} from ${total} total`)

      // Reload chat list
      const r2 = await api('GET', '/api/chats')
      if (r2.ok) setChats(r2.data)

    } catch(e: any) {
      setImportMsg('❌ ' + e.message)
    }

    setImporting(false)
  }

  const p = active ? (PLATFORM[active.source] || PLATFORM.other) : null

  const STEPS: Record<string, string[]> = {
    claude:  ['claude.ai → Profile photo (bottom-left)', 'Settings → Privacy & Data → Export Data', 'Wait for email → download zip', 'Extract zip → select conversations.json here'],
    chatgpt: ['chatgpt.com → Profile photo (top-right)', 'Settings → Data Controls → Export Data', 'Wait for email → download zip', 'Extract zip → select conversations.json here'],
    gemini:  ['takeout.google.com → Deselect all', 'Select only Gemini Apps → Create export', 'Download zip → extract', 'Select MyActivity.json here'],
    cursor:  ['No export — open Cursor IDE', 'Select all chat text → copy', 'Use format: You: / Cursor:', 'Paste below'],
  }
  const NOTES: Record<string, string> = {
    claude: 'Your file is 97MB — this is normal. We split it into small batches automatically.',
    chatgpt: 'Large files are sent in batches automatically.',
    gemini: 'Gemini exports only have titles, not full message content.',
    cursor: 'Paste raw conversation text in You:/Cursor: format.',
  }

  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 86px)', overflow: 'hidden', margin: -14 }}>
      {/* LEFT — list */}
      <div style={{ width: 300, flexShrink: 0, borderRight: '1px solid var(--b)', display: 'flex', flexDirection: 'column', background: 'var(--bg2)' }}>
        <div style={{ padding: 8, borderBottom: '1px solid var(--b)', display: 'flex', gap: 6 }}>
          <a href="/dashboard/chats/new" className="btn btn-pri btn-sm" style={{ flex: 1, textAlign: 'center', justifyContent: 'center' }}>✨ New Chat</a>
          <button className="btn btn-sm" onClick={() => { setShowImport(!showImport); setImportMsg(''); setSelectedFile(null) }}>📥 Import</button>
        </div>

        {/* Import panel */}
        {showImport && (
          <div style={{ borderBottom: '1px solid var(--b)', background: 'var(--bg3)', padding: 12, overflowY: 'auto', maxHeight: 480 }}>
            {/* Platform tabs */}
            <div style={{ display: 'flex', gap: 3, marginBottom: 10 }}>
              {Object.entries({ claude: '◆', chatgpt: '⬡', gemini: '✦', cursor: '⌥' }).map(([k, icon]) => (
                <button key={k} onClick={() => { setImportPlatform(k); setSelectedFile(null); setImportMsg('') }}
                  style={{ flex: 1, padding: '5px 2px', borderRadius: 6, border: 'none', fontSize: 10, fontWeight: 700, cursor: 'pointer',
                    background: importPlatform === k ? PLATFORM[k].color : 'var(--bg2)',
                    color: importPlatform === k ? '#fff' : 'var(--t3)' }}>
                  {icon} {k === 'chatgpt' ? 'GPT' : k.charAt(0).toUpperCase() + k.slice(1)}
                </button>
              ))}
            </div>

            {/* Steps */}
            <div style={{ marginBottom: 10 }}>
              {STEPS[importPlatform].map((s, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, padding: '4px 0', fontSize: 10, color: 'var(--t2)', borderBottom: '1px solid var(--b)' }}>
                  <span style={{ width: 16, height: 16, borderRadius: '50%', background: PLATFORM[importPlatform].color + '25', color: PLATFORM[importPlatform].color, fontSize: 9, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
                  <span>{s}</span>
                </div>
              ))}
              <div style={{ fontSize: 10, color: 'var(--amb)', marginTop: 6, lineHeight: 1.5 }}>ℹ️ {NOTES[importPlatform]}</div>
            </div>

            {/* File picker */}
            {importPlatform !== 'cursor' ? (
              <>
                <input ref={fileInputRef} type="file" accept=".json" onChange={onFileSelect} style={{ display: 'none' }} />
                <div onClick={() => !importing && fileInputRef.current?.click()} style={{
                  border: `2px dashed ${selectedFile ? PLATFORM[importPlatform].color : 'var(--b)'}`,
                  borderRadius: 8, padding: '14px 8px', textAlign: 'center',
                  cursor: importing ? 'not-allowed' : 'pointer',
                  background: selectedFile ? PLATFORM[importPlatform].color + '08' : 'var(--bg2)',
                  marginBottom: 8, transition: '.2s'
                }}>
                  {selectedFile ? (
                    <>
                      <div style={{ fontSize: 20, marginBottom: 4 }}>✅</div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--grn)' }}>{selectedFile.name}</div>
                      <div style={{ fontSize: 10, color: 'var(--t3)' }}>{(selectedFile.size / 1024 / 1024).toFixed(1)} MB selected</div>
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: 28, marginBottom: 6 }}>📂</div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--t2)' }}>Click to select file</div>
                      <div style={{ fontSize: 10, color: 'var(--t3)', marginTop: 2 }}>conversations.json</div>
                    </>
                  )}
                </div>
              </>
            ) : (
              <textarea id="cursor-text" rows={5} placeholder={'You: message here\nCursor: reply here\nYou: next message'}
                style={{ fontSize: 10, fontFamily: 'monospace', resize: 'vertical', marginBottom: 8 }} />
            )}

            {/* Progress */}
            {importProgress > 0 && (
              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--t3)', marginBottom: 3 }}>
                  <span>{importStats.batch > 0 ? `Batch ${importStats.batch}/${importStats.batches}` : ''}</span>
                  <span>{importProgress}%</span>
                </div>
                <div style={{ background: 'var(--bg2)', borderRadius: 99, height: 5, overflow: 'hidden' }}>
                  <div style={{ height: 5, background: PLATFORM[importPlatform].color, width: importProgress + '%', borderRadius: 99, transition: 'width .3s ease' }} />
                </div>
                {importStats.saved > 0 && (
                  <div style={{ fontSize: 10, color: 'var(--grn)', marginTop: 3 }}>✅ {importStats.saved} saved so far...</div>
                )}
              </div>
            )}

            {/* Status */}
            {importMsg && (
              <div style={{
                fontSize: 11, marginBottom: 8, padding: '8px 10px', borderRadius: 7, lineHeight: 1.6,
                background: importMsg.startsWith('✅') ? '#22c55e10' : importMsg.startsWith('❌') ? '#ef444410' : '#4f6ef710',
                color: importMsg.startsWith('✅') ? 'var(--grn)' : importMsg.startsWith('❌') ? 'var(--red)' : 'var(--t2)',
                border: `1px solid ${importMsg.startsWith('✅') ? '#22c55e30' : importMsg.startsWith('❌') ? '#ef444430' : '#4f6ef730'}`
              }}>{importMsg}</div>
            )}

            <button onClick={doImport} disabled={importing || (!selectedFile && importPlatform !== 'cursor')}
              style={{ width: '100%', padding: '9px 0', borderRadius: 7, border: 'none', fontSize: 12, fontWeight: 700,
                cursor: importing ? 'not-allowed' : 'pointer', opacity: (!selectedFile && importPlatform !== 'cursor') ? .5 : 1,
                background: importing ? 'var(--bg2)' : PLATFORM[importPlatform].color, color: importing ? 'var(--t2)' : '#fff' }}>
              {importing ? `⏳ Importing batch ${importStats.batch}/${importStats.batches}...` : `📥 Import ${PLATFORM[importPlatform].name}`}
            </button>
          </div>
        )}

        {/* Chat list */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {loading ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--t3)', fontSize: 11 }}>Loading...</div>
          ) : chats.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center' }}>
              <div style={{ fontSize: 36, marginBottom: 8 }}>💬</div>
              <div style={{ fontSize: 12, color: 'var(--t3)', marginBottom: 12 }}>No chats yet</div>
              <button className="btn btn-pri btn-sm" onClick={() => setShowImport(true)}>📥 Import</button>
            </div>
          ) : (
            [...chats.filter(c => c.starred), ...chats.filter(c => !c.starred)].map(c => {
              const plt = PLATFORM[c.source] || PLATFORM.other
              return (
                <div key={c.id} onClick={() => openChat(c)} style={{
                  padding: '8px 10px', borderBottom: '1px solid var(--b)', cursor: 'pointer',
                  borderLeft: `3px solid ${plt.color}`,
                  background: active?.id === c.id ? plt.color + '10' : 'transparent'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                    <span style={{ color: plt.color, fontSize: 12 }}>{plt.icon}</span>
                    <span style={{ fontSize: 11, fontWeight: 600, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.title || 'Untitled Chat'}
                    </span>
                    {c.starred && <span style={{ color: '#f59e0b' }}>★</span>}
                  </div>
                  <div style={{ fontSize: 9, color: 'var(--t3)', display: 'flex', gap: 5 }}>
                    <span style={{ color: plt.color, fontWeight: 600 }}>{plt.name}</span>
                    <span>· {c.message_count || 0} msgs</span>
                    <span>· {new Date(c.updated_at).toLocaleDateString()}</span>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* RIGHT — messages */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {active && p ? (
          <>
            <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--b)', background: 'var(--bg2)', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: p.color + '20', border: `1px solid ${p.color}40`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: p.color, fontSize: 14, fontWeight: 700 }}>{p.icon}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{active.title || 'Untitled'}</div>
                <div style={{ fontSize: 10, color: 'var(--t3)' }}>{p.name} · {msgs.length} messages · {new Date(active.updated_at).toLocaleDateString()}</div>
              </div>
              <button onClick={async () => {
                const r = await api('PATCH', `/api/chats/${active.id}`, { starred: !active.starred })
                if (r.ok) { setActive((x: any) => ({ ...x, starred: !x.starred })); setChats(cs => cs.map(c => c.id === active.id ? { ...c, starred: !c.starred } : c)) }
              }} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 20, color: active.starred ? '#f59e0b' : 'var(--t3)' }}>
                {active.starred ? '★' : '☆'}
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
              {msgs.map((m, i) => {
                const isUser = m.role === 'user' || m.role === 'human'
                const dt = m.created_at ? new Date(m.created_at) : null
                return (
                  <div key={i} style={{ display: 'flex', justifyContent: isUser ? 'flex-end' : 'flex-start', padding: '5px 16px', gap: 8 }}>
                    {!isUser && <div style={{ width: 28, height: 28, borderRadius: '50%', background: p.color + '20', border: `1px solid ${p.color}40`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: p.color, fontSize: 12, fontWeight: 700, flexShrink: 0, marginTop: 4 }}>{p.icon}</div>}
                    <div style={{ maxWidth: '80%' }}>
                      <div style={{ fontSize: 9, color: 'var(--t3)', marginBottom: 3, textAlign: isUser ? 'right' : 'left' }}>
                        {isUser ? 'You' : p.name}{dt ? ' · ' + dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) + ' · ' + dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}
                      </div>
                      <div style={{ background: isUser ? 'var(--acc)' : 'var(--bg3)', color: isUser ? '#fff' : 'var(--t)', border: isUser ? 'none' : '1px solid var(--b)', borderRadius: isUser ? '18px 18px 4px 18px' : '4px 18px 18px 18px', padding: '10px 14px', fontSize: 13, lineHeight: 1.7, wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
                        {m.content}
                      </div>
                    </div>
                  </div>
                )
              })}
              {sending && (
                <div style={{ display: 'flex', padding: '5px 16px', gap: 8 }}>
                  <div style={{ width: 28, height: 28, borderRadius: '50%', background: p.color + '20', display: 'flex', alignItems: 'center', justifyContent: 'center', color: p.color, fontSize: 12 }}>{p.icon}</div>
                  <div style={{ background: 'var(--bg3)', border: '1px solid var(--b)', borderRadius: '4px 18px 18px 18px', padding: '12px 16px', display: 'flex', gap: 4, alignItems: 'center' }}>
                    {[0,150,300].map(d => <span key={d} style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--t3)', animation: `blink 1s ${d}ms infinite` }} />)}
                  </div>
                </div>
              )}
              <div ref={msgsEndRef} />
            </div>

            {(active.source === 'claude' || active.source === 'vault') && (
              <div style={{ padding: 10, borderTop: '1px solid var(--b)', background: 'var(--bg2)', display: 'flex', gap: 8, flexShrink: 0 }}>
                <textarea rows={2} value={input} onChange={e => setInput(e.target.value)}
                  placeholder="Continue this conversation... (Ctrl+Enter to send)"
                  onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); send() } }}
                  style={{ flex: 1, resize: 'none', padding: '8px 10px', fontSize: 12, fontFamily: 'inherit' }} />
                <button className="btn btn-pri" onClick={send} disabled={sending} style={{ alignSelf: 'flex-end' }}>↑</button>
              </div>
            )}
          </>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--t3)' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 48, marginBottom: 12 }}>💬</div>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Select a chat</div>
              <div style={{ fontSize: 12, marginBottom: 16 }}>or import from Claude, ChatGPT, Gemini</div>
              <button className="btn btn-pri" onClick={() => setShowImport(true)}>📥 Import Chats</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
