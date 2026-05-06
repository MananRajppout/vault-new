'use client'
import { useEffect, useState, useRef } from 'react'
import { api } from '@/lib/api'

const PLATFORM: Record<string, { color: string; icon: string; name: string }> = {
  claude:  { color: '#d97706', icon: '◆', name: 'Claude'  },
  chatgpt: { color: '#10a37f', icon: '⬡', name: 'ChatGPT' },
  gemini:  { color: '#4285f4', icon: '✦', name: 'Gemini'  },
  cursor:  { color: '#8b5cf6', icon: '⌥', name: 'Cursor'  },
  vault:   { color: '#4f6ef7', icon: 'V', name: 'Vault'   },
  other:   { color: '#7c8296', icon: '○', name: 'Other'   },
}

type View = 'chat' | 'import' | 'url'

function renderContent(text: string) {
  if (!text) return ''
  // Code blocks
  text = text.replace(/```([\w]*)?\n?([\s\S]*?)```/g, (_, lang, code) =>
    `<div style="margin:8px 0;border-radius:7px;overflow:hidden;border:1px solid #ffffff15">` +
    `<div style="background:#0d1117;padding:5px 10px;font-size:10px;color:#7c8296;font-family:monospace">${lang||'code'}</div>` +
    `<pre style="margin:0;padding:12px;background:#0d1117;color:#e2e4ed;font-family:monospace;font-size:12px;overflow-x:auto;white-space:pre-wrap">${code.replace(/</g,'&lt;')}</pre></div>`
  )
  // Inline code
  text = text.replace(/`([^`]+)`/g, '<code style="background:#ffffff12;padding:1px 5px;border-radius:3px;font-family:monospace;font-size:11px">$1</code>')
  // Bold
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  // Newlines
  text = text.replace(/\n/g, '<br>')
  return text
}

export default function ChatsPage() {
  const [chats, setChats]         = useState<any[]>([])
  const [active, setActive]       = useState<any>(null)
  const [msgs, setMsgs]           = useState<any[]>([])
  const [loading, setLoading]     = useState(true)
  const [sending, setSending]     = useState(false)
  const [input, setInput]         = useState('')
  const [view, setView]           = useState<View>('chat')
  const [search, setSearch]       = useState('')
  const [renaming, setRenaming]   = useState<string|null>(null)
  const [renameVal, setRenameVal] = useState('')
  const [creating, setCreating]   = useState(false)
  const [newTitle, setNewTitle]   = useState('')
  const [showNewForm, setShowNewForm] = useState(false)
  
  // Import state
  const [importPlatform, setImportPlatform] = useState('claude')
  const [selectedFile, setSelectedFile]     = useState<File|null>(null)
  const [importing, setImporting]           = useState(false)
  const [importMsg, setImportMsg]           = useState('')
  const [importProgress, setImportProgress] = useState(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  
  // URL import state
  const [importUrl, setImportUrl]   = useState('')
  const [urlImporting, setUrlImporting] = useState(false)
  const [urlMsg, setUrlMsg]         = useState('')

  const msgsEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => { loadChats() }, [])
  useEffect(() => { msgsEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])

  async function loadChats() {
    setLoading(true)
    const r = await api('GET', '/api/chats?limit=200')
    if (r.ok) setChats(r.data)
    setLoading(false)
  }

  async function openChat(c: any) {
    setActive(c)
    setView('chat')
    const r = await api('GET', `/api/chats/${c.id}`)
    if (r.ok) setMsgs(r.data.messages || [])
  }

  async function startNewChat() {
    if (!newTitle.trim()) return
    setCreating(true)
    const r = await api('POST', '/api/chats', { title: newTitle, source: 'vault' })
    if (r.ok) {
      const newChat = { ...r.data, message_count: 0 }
      setChats(p => [newChat, ...p])
      setActive(newChat)
      setMsgs([])
      setView('chat')
      setNewTitle('')
      setShowNewForm(false)
    }
    setCreating(false)
  }

  async function send() {
    if (!input.trim() || !active || sending) return
    const text = input.trim()
    setSending(true)
    setInput('')
    const userMsg = { role: 'user', content: text, created_at: new Date().toISOString() }
    setMsgs(p => [...p, userMsg])

    const r = await api('POST', `/api/chat/send/${active.id}`, { content: text })
    if (r.ok) {
      setMsgs(p => [...p, {
        role: 'assistant',
        content: r.data.reply,
        created_at: new Date().toISOString(),
        model: r.data.model,
        provider: r.data.provider,
        lane: r.data.lane
      }])
      // Update chat in sidebar
      setChats(p => p.map(c => c.id === active.id
        ? { ...c, message_count: (c.message_count||0) + 2, updated_at: new Date().toISOString() }
        : c
      ))
      if (r.data.warning) setMsgs(p => [...p, { role: 'system', content: '⏳ ' + r.data.warning, created_at: new Date().toISOString() }])
    } else {
      setMsgs(p => [...p, { role: 'system', content: '❌ Error: ' + r.data.error, created_at: new Date().toISOString() }])
    }
    setSending(false)
  }

  async function renameChat(id: string, title: string) {
    await api('PATCH', `/api/chats/${id}`, { title })
    setChats(p => p.map(c => c.id === id ? { ...c, title } : c))
    if (active?.id === id) setActive((a: any) => ({ ...a, title }))
    setRenaming(null)
  }

  async function deleteChat(id: string) {
    if (!confirm('Delete this chat?')) return
    await api('DELETE', `/api/chats/${id}`)
    setChats(p => p.filter(c => c.id !== id))
    if (active?.id === id) { setActive(null); setMsgs([]) }
  }

  async function toggleStar(id: string, starred: boolean) {
    await api('PATCH', `/api/chats/${id}`, { starred: !starred })
    setChats(p => p.map(c => c.id === id ? { ...c, starred: !starred } : c))
  }

  // File import
  async function doImport() {
    if (!selectedFile) { setImportMsg('❌ Select a file first'); return }
    setImporting(true); setImportMsg('📖 Reading file...'); setImportProgress(10)
    try {
      const text = await new Promise<string>((res, rej) => {
        const reader = new FileReader()
        reader.onload = e => res(e.target?.result as string)
        reader.onerror = () => rej(new Error('Read failed'))
        reader.readAsText(selectedFile)
      })
      setImportMsg('🔍 Parsing...'); setImportProgress(40)
      const parsed = JSON.parse(text)
      setImportMsg('💾 Saving...'); setImportProgress(70)
      const r = await api('POST', '/api/import/platform', { platform: importPlatform, json_data: parsed })
      setImportProgress(100)
      if (r.ok) {
        setImportMsg(`✅ Imported ${r.data.saved} chats (${r.data.messages} messages)`)
        loadChats()
      } else setImportMsg('❌ ' + r.data.error)
    } catch(e: any) { setImportMsg('❌ ' + e.message) }
    setImporting(false)
  }

  // URL import - fetch public shared chat
  async function doUrlImport() {
    if (!importUrl.trim()) { setUrlMsg('❌ Enter a URL'); return }
    setUrlImporting(true); setUrlMsg('🔍 Fetching conversation...')
    const r = await api('POST', '/api/import/url', { url: importUrl })
    if (r.ok) {
      setUrlMsg(`✅ Imported "${r.data.title}" — ${r.data.messages} messages`)
      loadChats()
      setImportUrl('')
    } else {
      setUrlMsg('❌ ' + r.data.error)
    }
    setUrlImporting(false)
  }

  const filteredChats = chats.filter(c =>
    !search || c.title?.toLowerCase().includes(search.toLowerCase())
  )
  const starred   = filteredChats.filter(c => c.starred)
  const unstarred = filteredChats.filter(c => !c.starred)
  const p = active ? (PLATFORM[active.source] || PLATFORM.other) : null

  return (
    <div style={{ display:'flex', height:'calc(100vh - 86px)', overflow:'hidden', margin:-14 }}>

      {/* ── SIDEBAR ── */}
      <div style={{ width:280, flexShrink:0, borderRight:'1px solid var(--b)', display:'flex', flexDirection:'column', background:'var(--bg2)' }}>
        
        {/* Top actions */}
        <div style={{ padding:8, borderBottom:'1px solid var(--b)', display:'flex', flexDirection:'column', gap:6 }}>
          {/* New Chat */}
          {showNewForm ? (
            <div style={{ display:'flex', gap:4 }}>
              <input autoFocus value={newTitle} onChange={e => setNewTitle(e.target.value)}
                onKeyDown={e => { if(e.key==='Enter') startNewChat(); if(e.key==='Escape') setShowNewForm(false) }}
                placeholder="Chat title..." style={{ flex:1, padding:'5px 8px', fontSize:11 }} />
              <button className="btn btn-pri btn-sm" onClick={startNewChat} disabled={creating}>
                {creating ? '...' : '✓'}
              </button>
              <button className="btn btn-sm" onClick={() => setShowNewForm(false)}>✕</button>
            </div>
          ) : (
            <button className="btn btn-pri" onClick={() => setShowNewForm(true)}
              style={{ justifyContent:'center', fontWeight:700, fontSize:12 }}>
              ✨ New Chat
            </button>
          )}
          
          {/* Import / URL buttons */}
          <div style={{ display:'flex', gap:4 }}>
            <button className="btn btn-sm" style={{ flex:1, justifyContent:'center', fontSize:10,
              background: view==='import'?'#4f6ef720':'', color: view==='import'?'var(--a2)':'' }}
              onClick={() => setView(view==='import'?'chat':'import')}>
              📥 Import File
            </button>
            <button className="btn btn-sm" style={{ flex:1, justifyContent:'center', fontSize:10,
              background: view==='url'?'#4f6ef720':'', color: view==='url'?'var(--a2)':'' }}
              onClick={() => setView(view==='url'?'chat':'url')}>
              🔗 Import URL
            </button>
          </div>

          {/* Search */}
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="🔍 Search chats..." style={{ padding:'5px 8px', fontSize:11 }} />
        </div>

        {/* Chat list */}
        <div style={{ flex:1, overflowY:'auto' }}>
          {loading ? <div style={{ padding:20, textAlign:'center', color:'var(--t3)', fontSize:11 }}>Loading...</div> : (
            <>
              {starred.length > 0 && (
                <>
                  <div style={{ padding:'6px 10px 2px', fontSize:9, fontWeight:700, color:'var(--amb)', textTransform:'uppercase', letterSpacing:'.06em' }}>★ Starred</div>
                  {starred.map(c => <ChatItem key={c.id} c={c} active={active} onOpen={openChat} onRename={(id,v)=>{setRenaming(id);setRenameVal(v)}} onDelete={deleteChat} onStar={toggleStar} renaming={renaming} renameVal={renameVal} setRenameVal={setRenameVal} doRename={renameChat} />)}
                  <div style={{ height:1, background:'var(--b)', margin:'4px 0' }} />
                </>
              )}
              {unstarred.length > 0 && (
                <>
                  {starred.length > 0 && <div style={{ padding:'6px 10px 2px', fontSize:9, fontWeight:700, color:'var(--t3)', textTransform:'uppercase', letterSpacing:'.06em' }}>Chats</div>}
                  {unstarred.map(c => <ChatItem key={c.id} c={c} active={active} onOpen={openChat} onRename={(id,v)=>{setRenaming(id);setRenameVal(v)}} onDelete={deleteChat} onStar={toggleStar} renaming={renaming} renameVal={renameVal} setRenameVal={setRenameVal} doRename={renameChat} />)}
                </>
              )}
              {!filteredChats.length && (
                <div style={{ padding:24, textAlign:'center' }}>
                  <div style={{ fontSize:28, marginBottom:8 }}>💬</div>
                  <div style={{ fontSize:11, color:'var(--t3)', marginBottom:12 }}>
                    {search ? 'No chats match' : 'No chats yet'}
                  </div>
                  {!search && <button className="btn btn-pri btn-sm" onClick={() => setShowNewForm(true)}>✨ Start chatting</button>}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ── MAIN AREA ── */}
      <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden' }}>

        {/* FILE IMPORT PANEL */}
        {view === 'import' && (
          <div style={{ padding:20, overflowY:'auto', flex:1 }}>
            <div style={{ fontSize:14, fontWeight:700, marginBottom:16 }}>📥 Import Chat History</div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:16 }}>
              {[
                { id:'claude',  icon:'◆', color:'#d97706', name:'Claude',  file:'conversations.json', steps:['claude.ai → Profile → Settings','Privacy & Data → Export Data','Download zip → extract','Select conversations.json'] },
                { id:'chatgpt', icon:'⬡', color:'#10a37f', name:'ChatGPT', file:'conversations.json', steps:['chatgpt.com → Profile → Settings','Data Controls → Export Data','Download zip → extract','Select conversations.json'] },
                { id:'gemini',  icon:'✦', color:'#4285f4', name:'Gemini',  file:'MyActivity.json',   steps:['takeout.google.com','Deselect all → select Gemini Apps','Export → download zip','Select MyActivity.json'] },
                { id:'cursor',  icon:'⌥', color:'#8b5cf6', name:'Cursor',  file:'Paste text',        steps:['Open Cursor → copy chat text','Use You: / Cursor: format','Paste in text box below','Click Import'] },
              ].map(pl => (
                <div key={pl.id} className="card" onClick={() => setImportPlatform(pl.id)}
                  style={{ cursor:'pointer', borderTop:`3px solid ${pl.color}`, borderColor: importPlatform===pl.id ? pl.color : 'var(--b)', background: importPlatform===pl.id ? pl.color+'08' : 'var(--bg2)' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
                    <span style={{ fontSize:18, color:pl.color }}>{pl.icon}</span>
                    <span style={{ fontSize:13, fontWeight:700 }}>{pl.name}</span>
                    {importPlatform===pl.id && <span style={{ marginLeft:'auto', fontSize:10, color:pl.color, fontWeight:700 }}>Selected ✓</span>}
                  </div>
                  {pl.steps.map((s,i) => (
                    <div key={i} style={{ display:'flex', gap:6, padding:'3px 0', fontSize:10, color:'var(--t2)', borderBottom:'1px solid var(--b)' }}>
                      <span style={{ width:14, height:14, borderRadius:'50%', background:pl.color+'20', color:pl.color, fontSize:8, fontWeight:700, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>{i+1}</span>
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className="card">
              <input ref={fileInputRef} type="file" accept=".json" onChange={e => setSelectedFile(e.target.files?.[0]||null)} style={{ display:'none' }} />
              <div onClick={() => fileInputRef.current?.click()} style={{
                border:`2px dashed ${selectedFile ? '#22c55e' : 'var(--b)'}`, borderRadius:8,
                padding:'20px', textAlign:'center', cursor:'pointer', marginBottom:12,
                background: selectedFile ? '#22c55e08' : 'var(--bg3)'
              }}>
                {selectedFile ? (
                  <><div style={{ fontSize:20, marginBottom:4 }}>✅</div>
                  <div style={{ fontSize:12, fontWeight:700, color:'var(--grn)' }}>{selectedFile.name}</div>
                  <div style={{ fontSize:10, color:'var(--t3)' }}>{(selectedFile.size/1024/1024).toFixed(1)} MB</div></>
                ) : (
                  <><div style={{ fontSize:28, marginBottom:4 }}>📂</div>
                  <div style={{ fontSize:12, color:'var(--t2)' }}>Click to select file</div></>
                )}
              </div>
              {importProgress > 0 && (
                <div style={{ background:'var(--bg3)', borderRadius:99, height:5, marginBottom:8 }}>
                  <div style={{ height:5, borderRadius:99, width:importProgress+'%', background:'var(--acc)', transition:'width .3s' }} />
                </div>
              )}
              {importMsg && <div style={{ fontSize:11, marginBottom:8, padding:'6px 10px', borderRadius:6,
                background: importMsg.startsWith('✅')?'#22c55e10':importMsg.startsWith('❌')?'#ef444410':'var(--bg3)',
                color: importMsg.startsWith('✅')?'var(--grn)':importMsg.startsWith('❌')?'var(--red)':'var(--t2)' }}>{importMsg}</div>}
              <button className="btn btn-pri" onClick={doImport} disabled={importing||!selectedFile} style={{ width:'100%', justifyContent:'center' }}>
                {importing ? '⏳ Importing...' : `📥 Import ${importPlatform.charAt(0).toUpperCase()+importPlatform.slice(1)}`}
              </button>
            </div>
          </div>
        )}

        {/* URL IMPORT PANEL */}
        {view === 'url' && (
          <div style={{ padding:20, overflowY:'auto', flex:1 }}>
            <div style={{ fontSize:14, fontWeight:700, marginBottom:8 }}>🔗 Import from URL</div>
            <div style={{ fontSize:12, color:'var(--t2)', marginBottom:16, lineHeight:1.8 }}>
              Paste a public share link from Claude.ai or ChatGPT. The conversation will be imported into your Vault.
            </div>
            <div className="card">
              <div style={{ marginBottom:12 }}>
                <label style={{ fontSize:11, color:'var(--t2)', display:'block', marginBottom:6 }}>Public share URL</label>
                <input value={importUrl} onChange={e => setImportUrl(e.target.value)}
                  onKeyDown={e => e.key==='Enter' && doUrlImport()}
                  placeholder="https://claude.ai/chat/share/... or https://chatgpt.com/share/..."
                  style={{ fontSize:12 }} />
              </div>
              <div style={{ background:'var(--bg3)', borderRadius:8, padding:10, marginBottom:12, fontSize:11, color:'var(--t3)', lineHeight:1.8 }}>
                <strong style={{ color:'var(--t2)' }}>How to get a share link:</strong><br/>
                <strong>Claude:</strong> Open any chat → Share button (top right) → Copy link<br/>
                <strong>ChatGPT:</strong> Open any chat → Share button → Copy link
              </div>
              {urlMsg && <div style={{ fontSize:11, marginBottom:10, padding:'6px 10px', borderRadius:6,
                background: urlMsg.startsWith('✅')?'#22c55e10':urlMsg.startsWith('❌')?'#ef444410':'var(--bg3)',
                color: urlMsg.startsWith('✅')?'var(--grn)':urlMsg.startsWith('❌')?'var(--red)':'var(--t2)' }}>{urlMsg}</div>}
              <button className="btn btn-pri" onClick={doUrlImport} disabled={urlImporting||!importUrl.trim()} style={{ width:'100%', justifyContent:'center' }}>
                {urlImporting ? '⏳ Fetching...' : '🔗 Import from URL'}
              </button>
            </div>
          </div>
        )}

        {/* CHAT VIEW */}
        {view === 'chat' && active && p && (
          <>
            {/* Header */}
            <div style={{ padding:'8px 16px', borderBottom:'1px solid var(--b)', background:'var(--bg2)', display:'flex', alignItems:'center', gap:10, flexShrink:0 }}>
              <div style={{ width:28, height:28, borderRadius:8, background:p.color+'20', border:`1px solid ${p.color}40`, display:'flex', alignItems:'center', justifyContent:'center', color:p.color, fontSize:13, fontWeight:700 }}>{p.icon}</div>
              <div style={{ flex:1, overflow:'hidden' }}>
                <div style={{ fontSize:13, fontWeight:700, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{active.title}</div>
                <div style={{ fontSize:10, color:'var(--t3)' }}>{p.name} · {msgs.length} messages</div>
              </div>
              <button onClick={() => toggleStar(active.id, active.starred)} style={{ background:'none', border:'none', cursor:'pointer', fontSize:18, color:active.starred?'#f59e0b':'var(--t3)' }} title={active.starred?'Unstar':'Star'}>
                {active.starred ? '★' : '☆'}
              </button>
              <button onClick={() => { setRenaming(active.id); setRenameVal(active.title) }} style={{ background:'none', border:'none', cursor:'pointer', fontSize:12, color:'var(--t3)', padding:'2px 6px' }} title="Rename">✏️</button>
              <button onClick={() => deleteChat(active.id)} style={{ background:'none', border:'none', cursor:'pointer', fontSize:12, color:'var(--t3)', padding:'2px 6px' }} title="Delete">🗑️</button>
            </div>

            {/* Rename inline */}
            {renaming === active.id && (
              <div style={{ padding:'8px 16px', borderBottom:'1px solid var(--b)', background:'var(--bg3)', display:'flex', gap:6 }}>
                <input autoFocus value={renameVal} onChange={e => setRenameVal(e.target.value)}
                  onKeyDown={e => { if(e.key==='Enter') renameChat(active.id, renameVal); if(e.key==='Escape') setRenaming(null) }}
                  style={{ flex:1, padding:'5px 8px', fontSize:12 }} />
                <button className="btn btn-pri btn-sm" onClick={() => renameChat(active.id, renameVal)}>Save</button>
                <button className="btn btn-sm" onClick={() => setRenaming(null)}>Cancel</button>
              </div>
            )}

            {/* Messages */}
            <div style={{ flex:1, overflowY:'auto', padding:'8px 0' }}>
              {msgs.length === 0 && (
                <div style={{ textAlign:'center', padding:60, color:'var(--t3)' }}>
                  <div style={{ fontSize:32, marginBottom:8 }}>{p.icon}</div>
                  <div style={{ fontSize:13, fontWeight:600, marginBottom:4 }}>Chat with {p.name}</div>
                  <div style={{ fontSize:11 }}>Type a message below to start</div>
                </div>
              )}
              {msgs.map((m, i) => {
                const isUser   = m.role === 'user'
                const isSystem = m.role === 'system'
                if (isSystem) return (
                  <div key={i} style={{ padding:'4px 20px' }}>
                    <div style={{ fontSize:11, color:'var(--amb)', background:'#f59e0b10', border:'1px solid #f59e0b30', borderRadius:6, padding:'6px 10px' }}>{m.content}</div>
                  </div>
                )
                const dt = m.created_at ? new Date(m.created_at) : new Date()
                const time = dt.toLocaleTimeString('en-US', { hour:'2-digit', minute:'2-digit' })
                return (
                  <div key={i} style={{ display:'flex', justifyContent:isUser?'flex-end':'flex-start', padding:'5px 16px', gap:8 }}>
                    {!isUser && <div style={{ width:28, height:28, borderRadius:'50%', background:p.color+'20', border:`1px solid ${p.color}40`, display:'flex', alignItems:'center', justifyContent:'center', color:p.color, fontSize:12, fontWeight:700, flexShrink:0, marginTop:4 }}>{p.icon}</div>}
                    <div style={{ maxWidth:'82%' }}>
                      <div style={{ fontSize:9, color:'var(--t3)', marginBottom:3, textAlign:isUser?'right':'left' }}>
                        {isUser ? 'You' : (m.model ? m.model.split('/').pop()?.split(':')[0] : p.name)} · {time}
                      </div>
                      <div style={{
                        background: isUser ? 'var(--acc)' : 'var(--bg3)',
                        color: isUser ? '#fff' : 'var(--t)',
                        border: isUser ? 'none' : '1px solid var(--b)',
                        borderRadius: isUser ? '18px 18px 4px 18px' : '4px 18px 18px 18px',
                        padding:'10px 14px', fontSize:13, lineHeight:1.7, wordBreak:'break-word'
                      }} dangerouslySetInnerHTML={{ __html: isUser ? m.content.replace(/</g,'&lt;') : renderContent(m.content) }} />
                    </div>
                  </div>
                )
              })}
              {sending && (
                <div style={{ display:'flex', padding:'5px 16px', gap:8, alignItems:'center' }}>
                  <div style={{ width:28, height:28, borderRadius:'50%', background:p.color+'20', display:'flex', alignItems:'center', justifyContent:'center', color:p.color, fontSize:12 }}>{p.icon}</div>
                  <div style={{ background:'var(--bg3)', border:'1px solid var(--b)', borderRadius:'4px 18px 18px 18px', padding:'12px 16px', display:'flex', gap:4 }}>
                    {[0,150,300].map(d => <span key={d} style={{ width:7, height:7, borderRadius:'50%', background:'var(--t3)', display:'inline-block', animation:`blink 1s ${d}ms infinite` }} />)}
                  </div>
                </div>
              )}
              <div ref={msgsEndRef} />
            </div>

            {/* Input */}
            <div style={{ padding:10, borderTop:'1px solid var(--b)', background:'var(--bg2)', flexShrink:0 }}>
              {/* Quick prompts */}
              <div style={{ display:'flex', gap:6, marginBottom:8, flexWrap:'wrap' }}>
                {['Explain this', 'What's missing?', 'Review the code', 'Summarize', 'Compare with another repo'].map(prompt => (
                  <button key={prompt} onClick={() => setInput(prompt)} style={{
                    padding:'3px 10px', borderRadius:99, fontSize:10, border:'1px solid var(--b)',
                    background:'var(--bg3)', color:'var(--t2)', cursor:'pointer', fontFamily:'inherit'
                  }}>{prompt}</button>
                ))}
              </div>
              <div style={{ display:'flex', gap:8 }}>
                <textarea value={input} onChange={e => setInput(e.target.value)}
                  onKeyDown={e => { if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();send()} }}
                  placeholder="Ask anything... (Ctrl+Enter to send)"
                  rows={2} style={{ flex:1, resize:'none', padding:'8px 10px', fontSize:13, fontFamily:'inherit', lineHeight:1.6 }} />
                <button className="btn btn-pri" onClick={send} disabled={sending||!input.trim()} style={{ alignSelf:'flex-end', padding:'8px 16px' }}>↑</button>
              </div>
              <div style={{ fontSize:10, color:'var(--t3)', marginTop:4 }}>Ctrl+Enter to send · Powered by {active.source === 'vault' ? 'Qwen2.5-VL-32B via Runpod' : p.name}</div>
            </div>
          </>
        )}

        {/* EMPTY STATE */}
        {view === 'chat' && !active && (
          <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center' }}>
            <div style={{ textAlign:'center', maxWidth:400 }}>
              <div style={{ fontSize:56, marginBottom:16 }}>💬</div>
              <div style={{ fontSize:16, fontWeight:700, marginBottom:8 }}>POM Vault AI Chat</div>
              <div style={{ fontSize:12, color:'var(--t2)', lineHeight:1.9, marginBottom:24 }}>
                Start a new conversation with your AI<br/>
                or import chats from Claude, ChatGPT, Gemini<br/>
                or paste a public share URL
              </div>
              <div style={{ display:'flex', gap:8, justifyContent:'center', flexWrap:'wrap' }}>
                <button className="btn btn-pri" onClick={() => setShowNewForm(true)}>✨ New Chat</button>
                <button className="btn" onClick={() => setView('import')}>📥 Import File</button>
                <button className="btn" onClick={() => setView('url')}>🔗 Import URL</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ── CHAT ITEM COMPONENT ───────────────────────────────────────────────
function ChatItem({ c, active, onOpen, onRename, onDelete, onStar, renaming, renameVal, setRenameVal, doRename }: any) {
  const [hover, setHover] = useState(false)
  const p = PLATFORM[c.source] || PLATFORM.other
  const isActive = active?.id === c.id

  return (
    <div onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{ padding:'6px 8px', margin:'1px 4px', borderRadius:6, cursor:'pointer',
        background: isActive ? '#4f6ef718' : hover ? '#ffffff06' : 'transparent',
        border: `1px solid ${isActive ? '#4f6ef730' : 'transparent'}` }}>
      {renaming === c.id ? (
        <div style={{ display:'flex', gap:4 }}>
          <input autoFocus value={renameVal} onChange={e => setRenameVal(e.target.value)}
            onKeyDown={e => { if(e.key==='Enter') doRename(c.id, renameVal); if(e.key==='Escape') doRename(c.id, c.title) }}
            onClick={e => e.stopPropagation()}
            style={{ flex:1, padding:'3px 6px', fontSize:11 }} />
        </div>
      ) : (
        <div style={{ display:'flex', alignItems:'center', gap:6 }} onClick={() => onOpen(c)}>
          <span style={{ color:p.color, fontSize:11, flexShrink:0 }}>{p.icon}</span>
          <span style={{ flex:1, fontSize:11, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', fontWeight: isActive?600:400 }}>
            {c.title || 'Untitled'}
          </span>
          {hover && (
            <div style={{ display:'flex', gap:2, flexShrink:0 }} onClick={e => e.stopPropagation()}>
              <button onClick={() => onStar(c.id, c.starred)} style={{ background:'none', border:'none', cursor:'pointer', fontSize:11, color:c.starred?'#f59e0b':'var(--t3)', padding:'1px 3px' }}>{c.starred?'★':'☆'}</button>
              <button onClick={() => onRename(c.id, c.title)} style={{ background:'none', border:'none', cursor:'pointer', fontSize:11, color:'var(--t3)', padding:'1px 3px' }}>✏️</button>
              <button onClick={() => onDelete(c.id)} style={{ background:'none', border:'none', cursor:'pointer', fontSize:11, color:'var(--t3)', padding:'1px 3px' }}>🗑️</button>
            </div>
          )}
        </div>
      )}
      {!renaming && (
        <div style={{ fontSize:9, color:'var(--t3)', paddingLeft:17, marginTop:1 }}>
          {c.message_count||0} msgs · {new Date(c.updated_at).toLocaleDateString()}
        </div>
      )}
    </div>
  )
}