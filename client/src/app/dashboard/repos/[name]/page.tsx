'use client'
import { useEffect, useState, useRef } from 'react'
import { api } from '@/lib/api'
import { initials } from '@/lib/utils'

type Tab = 'commits' | 'ai' | 'compare'

export default function RepoPage({ params }: { params: { name: string } }) {
  const [commits, setCommits] = useState<any[]>([])
  const [loading, setLoading]   = useState(true)
  const [tab, setTab]           = useState<Tab>('commits')

  // AI Chat
  const [msgs, setMsgs]         = useState<any[]>([])
  const [input, setInput]       = useState('')
  const [sending, setSending]   = useState(false)
  const [chatId, setChatId]     = useState<string|null>(null)
  const msgsEndRef = useRef<HTMLDivElement>(null)

  // Compare
  const [compareRepo, setCompareRepo]     = useState('')
  const [comparing, setComparing]         = useState(false)
  const [compareResult, setCompareResult] = useState('')
  const [repos, setRepos]                 = useState<any[]>([])
  const [generateRepo, setGenerateRepo]   = useState(false)
  const [generating, setGenerating]       = useState(false)
  const [generateResult, setGenerateResult] = useState('')

  useEffect(() => {
    api('GET', `/api/log/${params.name}`).then(r => {
      if (r.ok) setCommits(r.data.commits || [])
      setLoading(false)
    })
    api('GET', '/api/repos').then(r => { if(r.ok) setRepos(r.data) })
  }, [params.name])

  useEffect(() => { msgsEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])

  // ── START CHAT WITH REPO CONTEXT ──────────────────────────────────
  async function startRepoChat() {
    if (msgs.length === 0) {
      // Create a chat for this repo
      const r = await api('POST', '/api/chats', {
        title: `AI Analysis: ${params.name}`,
        source: 'vault',
        repo: params.name
      })
      if (r.ok) setChatId(r.data.id)
    }
  }

  async function sendRepoMsg() {
    if (!input.trim() || sending) return
    const text = input.trim()
    setSending(true)
    setInput('')

    // Add context about this repo to first message
    const contextPrefix = msgs.length === 0
      ? `I am working on the repository "${params.name}" which has ${commits.length} commits. The latest commits are: ${commits.slice(0,3).map(c=>c.message).join(', ')}.

`
      : ''

    const fullMsg = contextPrefix + text
    setMsgs(p => [...p, { role: 'user', content: text }])

    let id = chatId
    if (!id) {
      const r = await api('POST', '/api/chats', { title: `AI: ${params.name}`, source: 'vault', repo: params.name })
      if (r.ok) { id = r.data.id; setChatId(id) }
    }

    if (id) {
      const r = await api('POST', `/api/chat/send/${id}`, { content: fullMsg })
      if (r.ok) {
        setMsgs(p => [...p, { role: 'assistant', content: r.data.reply, model: r.data.model, lane: r.data.lane }])
        if (r.data.warning) setMsgs(p => [...p, { role: 'system', content: r.data.warning }])
      } else {
        setMsgs(p => [...p, { role: 'system', content: '❌ ' + r.data.error }])
      }
    }
    setSending(false)
  }

  // ── COMPARE TWO REPOS ──────────────────────────────────────────────
  async function compareRepos() {
    if (!compareRepo) return
    setComparing(true)
    setCompareResult('')

    // Get both repos' commit history
    const [r1, r2] = await Promise.all([
      api('GET', `/api/log/${params.name}`),
      api('GET', `/api/log/${compareRepo}`)
    ])

    const repo1Info = r1.ok ? r1.data : { commits: [] }
    const repo2Info = r2.ok ? r2.data : { commits: [] }

    const prompt = `Compare these two repositories and tell me:
1. What features/functionality does "${params.name}" have that "${compareRepo}" is missing?
2. What does "${compareRepo}" have that "${params.name}" is missing?
3. What are the key architectural differences?
4. What should be added to make "${params.name}" more complete?

Repository 1: ${params.name}
Commits (${repo1Info.commits?.length || 0} total):
${(repo1Info.commits||[]).slice(0,10).map((c: any) => `- ${c.message}`).join('
')}

Repository 2: ${compareRepo}
Commits (${repo2Info.commits?.length || 0} total):
${(repo2Info.commits||[]).slice(0,10).map((c: any) => `- ${c.message}`).join('
')}

Give a detailed analysis with specific recommendations.`

    // Create a compare chat
    const chatR = await api('POST', '/api/chats', {
      title: `Compare: ${params.name} vs ${compareRepo}`,
      source: 'vault',
      repo: params.name
    })

    if (chatR.ok) {
      const r = await api('POST', `/api/chat/send/${chatR.data.id}`, { content: prompt })
      if (r.ok) setCompareResult(r.data.reply)
      else setCompareResult('❌ Error: ' + r.data.error)
    }
    setComparing(false)
  }

  // ── AI GENERATES NEW REPO ──────────────────────────────────────────
  async function generateMissingCode() {
    setGenerating(true)
    setGenerateResult('')

    const prompt = `Based on the repository "${params.name}" with these commits:
${commits.slice(0,15).map(c => `- ${c.message}`).join('
')}

${compareRepo ? `Compared to "${compareRepo}", identify what's missing and` : 'Analyze what features are incomplete or missing and'}
generate the actual code/implementation for the most critical missing pieces.

For each missing feature:
1. Explain what it does and why it's needed
2. Write the complete implementation code
3. Show exactly where it fits in the codebase

Be specific and write real, production-ready code.`

    const chatR = await api('POST', '/api/chats', {
      title: `Generated Code: ${params.name}`,
      source: 'vault',
      repo: params.name
    })

    if (chatR.ok) {
      const r = await api('POST', `/api/chat/send/${chatR.data.id}`, { content: prompt })
      if (r.ok) setGenerateResult(r.data.reply)
      else setGenerateResult('❌ ' + r.data.error)
    }
    setGenerating(false)
  }

  const sc: Record<string,string> = { approved:'var(--grn)', pending:'var(--amb)', rejected:'var(--red)' }

  function renderMarkdown(text: string) {
    if (!text) return ''
    text = text.replace(/```([\w]*)?\n?([\s\S]*?)```/g, (_, lang, code) =>
      `<div style="margin:8px 0;border-radius:7px;overflow:hidden;border:1px solid #ffffff15">` +
      `<div style="background:#0d1117;padding:4px 10px;font-size:10px;color:#7c8296;font-family:monospace">${lang||'code'}</div>` +
      `<pre style="margin:0;padding:12px;background:#0d1117;color:#e2e4ed;font-family:monospace;font-size:12px;overflow-x:auto;white-space:pre-wrap">${code.replace(/</g,'&lt;')}</pre></div>`
    )
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    text = text.replace(/^### (.+)$/gm, '<div style="font-size:13px;font-weight:700;margin:12px 0 6px">$1</div>')
    text = text.replace(/^## (.+)$/gm, '<div style="font-size:14px;font-weight:700;margin:14px 0 8px">$1</div>')
    text = text.replace(/^# (.+)$/gm, '<div style="font-size:16px;font-weight:700;margin:16px 0 10px">$1</div>')
    text = text.replace(/^[•\-] (.+)$/gm, '<div style="display:flex;gap:6px;margin:2px 0"><span style="color:var(--t3)">•</span><span>$1</span></div>')
    text = text.replace(/\n/g, '<br>')
    return text
  }

  return (
    <div>
      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:14 }}>
        <div style={{ flex:1 }}>
          <div style={{ fontSize:16, fontWeight:800, fontFamily:'monospace' }}>📦 {params.name}</div>
          <div style={{ fontSize:11, color:'var(--t3)' }}>{commits.length} commits</div>
        </div>
        <a href="/dashboard/repos" className="btn btn-sm">← All Repos</a>
      </div>

      {/* Tabs */}
      <div style={{ display:'flex', gap:2, background:'var(--bg3)', borderRadius:8, padding:3, marginBottom:14 }}>
        {([['commits','📋 Commits'],['ai','🤖 Ask AI'],['compare','⚖️ Compare & Generate']] as [Tab,string][]).map(([t,label]) => (
          <button key={t} onClick={() => setTab(t)} style={{
            flex:1, padding:'7px', borderRadius:6, border:'none', fontSize:12, fontWeight:600,
            cursor:'pointer', background:tab===t?'var(--acc)':'transparent', color:tab===t?'#fff':'var(--t2)', fontFamily:'inherit'
          }}>{label}</button>
        ))}
      </div>

      {/* ── COMMITS TAB ── */}
      {tab === 'commits' && (
        loading ? <div style={{ color:'var(--t3)' }}>Loading...</div> : (
          <div className="card" style={{ padding:0, overflow:'hidden' }}>
            <table>
              <thead><tr><th>Hash</th><th>Message</th><th>Author</th><th>Files</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {!commits.length ? <tr><td colSpan={6} style={{ textAlign:'center', padding:30, color:'var(--t3)' }}>No commits yet — push code with the CLI</td></tr> :
                  commits.map(c => (
                    <tr key={c.id}>
                      <td style={{ fontFamily:'monospace', fontSize:10, color:'var(--a2)' }}>{c.id?.slice(0,10)}</td>
                      <td style={{ fontWeight:500, fontSize:11 }}>{c.message}</td>
                      <td><div style={{ display:'flex', alignItems:'center', gap:6 }}>
                        <div className="avatar" style={{ width:22, height:22, fontSize:8 }}>{initials(c.author||'?')}</div>
                        <span style={{ fontSize:11, color:'var(--t2)' }}>{c.author||'—'}</span>
                      </div></td>
                      <td style={{ fontFamily:'monospace' }}>{c.file_count||0}</td>
                      <td><span style={{ fontSize:9, fontWeight:700, color:sc[c.status]||'var(--grn)' }}>{c.status||'approved'}</span></td>
                      <td style={{ fontSize:10, color:'var(--t3)' }}>{new Date(c.created_at).toLocaleString()}</td>
                    </tr>
                  ))
                }
              </tbody>
            </table>
          </div>
        )
      )}

      {/* ── ASK AI TAB ── */}
      {tab === 'ai' && (
        <div style={{ display:'flex', flexDirection:'column', height:'calc(100vh - 200px)' }}>
          {/* Quick action buttons */}
          <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginBottom:12 }}>
            {[
              { label:'📋 Summarize this repo', prompt:`Summarize what the repository "${params.name}" does based on these commits: ${commits.slice(0,10).map(c=>c.message).join(', ')}` },
              { label:'🐛 Find potential bugs', prompt:`Based on the commit history of "${params.name}", what potential bugs or issues should I be aware of? Commits: ${commits.slice(0,10).map(c=>c.message).join(', ')}` },
              { label:'✨ What's missing?', prompt:`Looking at the repository "${params.name}" with ${commits.length} commits, what features or improvements are likely missing? What would make this more complete?` },
              { label:'📚 Generate docs', prompt:`Generate comprehensive documentation for the repository "${params.name}". Based on the commits: ${commits.slice(0,10).map(c=>c.message).join(', ')}` },
              { label:'🔐 Security review', prompt:`Do a security review of the repository "${params.name}". Based on the commit messages, identify potential security concerns: ${commits.slice(0,10).map(c=>c.message).join(', ')}` },
              { label:'🚀 Deployment plan', prompt:`Create a production deployment plan for the repository "${params.name}". Include server requirements, environment variables, and steps.` },
            ].map(btn => (
              <button key={btn.label} onClick={() => { setInput(btn.prompt); startRepoChat() }} style={{
                padding:'5px 12px', borderRadius:99, fontSize:11, border:'1px solid var(--b)',
                background:'var(--bg2)', color:'var(--t2)', cursor:'pointer', fontFamily:'inherit'
              }}>{btn.label}</button>
            ))}
          </div>

          {/* Messages */}
          <div style={{ flex:1, overflowY:'auto', border:'1px solid var(--b)', borderRadius:10, padding:12, background:'var(--bg2)', marginBottom:10 }}>
            {msgs.length === 0 && (
              <div style={{ textAlign:'center', padding:40, color:'var(--t3)' }}>
                <div style={{ fontSize:32, marginBottom:8 }}>🤖</div>
                <div style={{ fontSize:13, fontWeight:600, marginBottom:4 }}>AI knows your repo</div>
                <div style={{ fontSize:11 }}>Ask anything about {params.name} or click a quick action above</div>
              </div>
            )}
            {msgs.map((m, i) => {
              const isUser = m.role === 'user'
              const isSystem = m.role === 'system'
              if (isSystem) return <div key={i} style={{ fontSize:11, color:'var(--amb)', padding:'4px 0' }}>{m.content}</div>
              return (
                <div key={i} style={{ marginBottom:12 }}>
                  <div style={{ fontSize:10, color:'var(--t3)', marginBottom:4 }}>
                    {isUser ? '👤 You' : '🤖 AI' + (m.model ? ' · ' + m.model.split('/').pop()?.split(':')[0] : '')}
                  </div>
                  <div style={{
                    background: isUser ? 'var(--acc)' : 'var(--bg3)',
                    color: isUser ? '#fff' : 'var(--t)',
                    borderRadius: isUser ? '12px 12px 4px 12px' : '4px 12px 12px 12px',
                    padding:'10px 14px', fontSize:13, lineHeight:1.7
                  }} dangerouslySetInnerHTML={{ __html: isUser ? m.content.replace(/</g,'&lt;') : renderMarkdown(m.content) }} />
                </div>
              )
            })}
            {sending && <div style={{ color:'var(--t3)', fontSize:12 }}>AI is thinking...</div>}
            <div ref={msgsEndRef} />
          </div>

          {/* Input */}
          <div style={{ display:'flex', gap:8 }}>
            <textarea value={input} onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();sendRepoMsg()} }}
              placeholder={`Ask AI about ${params.name}... (Ctrl+Enter)`}
              rows={2} style={{ flex:1, resize:'none', padding:'8px 10px', fontSize:13, fontFamily:'inherit' }} />
            <button className="btn btn-pri" onClick={sendRepoMsg} disabled={sending||!input.trim()} style={{ alignSelf:'flex-end' }}>↑</button>
          </div>
        </div>
      )}

      {/* ── COMPARE & GENERATE TAB ── */}
      {tab === 'compare' && (
        <div>
          {/* Compare section */}
          <div className="card" style={{ marginBottom:14 }}>
            <div style={{ fontSize:13, fontWeight:700, marginBottom:12 }}>⚖️ Compare with Another Repo</div>
            <div style={{ fontSize:11, color:'var(--t2)', marginBottom:12, lineHeight:1.8 }}>
              AI will analyze both repos and tell you exactly what each is missing, the architectural differences, and specific recommendations.
            </div>
            <div style={{ display:'flex', gap:8, marginBottom:12, alignItems:'center' }}>
              <div style={{ padding:'8px 12px', background:'var(--bg3)', borderRadius:7, fontSize:12, fontWeight:600, color:'var(--a2)', fontFamily:'monospace' }}>📦 {params.name}</div>
              <span style={{ color:'var(--t3)', fontSize:14 }}>vs</span>
              <select value={compareRepo} onChange={e => setCompareRepo(e.target.value)} style={{ flex:1 }}>
                <option value="">Select repo to compare with...</option>
                {repos.filter(r => r.name !== params.name).map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
              </select>
              <button className="btn btn-pri" onClick={compareRepos} disabled={comparing||!compareRepo}>
                {comparing ? '⏳ Analyzing...' : '⚖️ Compare'}
              </button>
            </div>

            {comparing && (
              <div style={{ background:'var(--bg3)', borderRadius:8, padding:16, textAlign:'center', color:'var(--t3)' }}>
                <div style={{ fontSize:20, marginBottom:8, animation:'spin 2s linear infinite', display:'inline-block' }}>⚙️</div>
                <div style={{ fontSize:12 }}>AI is analyzing both repositories... (may take 30-90s)</div>
              </div>
            )}

            {compareResult && (
              <div style={{ background:'var(--bg2)', border:'1px solid var(--b)', borderRadius:10, padding:16, fontSize:13, lineHeight:1.8 }}
                dangerouslySetInnerHTML={{ __html: renderMarkdown(compareResult) }} />
            )}
          </div>

          {/* Generate missing code section */}
          <div className="card">
            <div style={{ fontSize:13, fontWeight:700, marginBottom:8 }}>⚡ AI Generates Missing Code</div>
            <div style={{ fontSize:11, color:'var(--t2)', marginBottom:14, lineHeight:1.8 }}>
              AI will analyze what's missing in <strong style={{ color:'var(--a2)' }}>{params.name}</strong> 
              {compareRepo ? ` compared to ${compareRepo}` : ''} and write the actual implementation code for the most critical gaps.
              This generates real, production-ready code you can copy directly into your project.
            </div>

            <div style={{ background:'#4f6ef710', border:'1px solid #4f6ef730', borderRadius:8, padding:12, marginBottom:14, fontSize:11, color:'var(--t2)' }}>
              💡 <strong>Tip:</strong> Run the comparison first, then generate code — the AI will use the comparison results to write more targeted, accurate code.
            </div>

            <button className="btn btn-pri" onClick={generateMissingCode} disabled={generating} style={{ marginBottom:14 }}>
              {generating ? '⏳ Generating code... (may take 60-90s)' : '🚀 Generate Missing Code'}
            </button>

            {generating && (
              <div style={{ background:'var(--bg3)', borderRadius:8, padding:16, textAlign:'center', color:'var(--t3)', marginBottom:14 }}>
                <div style={{ fontSize:20, marginBottom:8, animation:'spin 2s linear infinite', display:'inline-block' }}>⚙️</div>
                <div style={{ fontSize:12 }}>AI is writing code for {params.name}...</div>
                <div style={{ fontSize:10, marginTop:4 }}>Qwen2.5-VL-32B is analyzing your repo and generating implementations</div>
              </div>
            )}

            {generateResult && (
              <div>
                <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:'var(--grn)' }}>✅ Generated Code</div>
                  <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(generateResult)}>📋 Copy All</button>
                </div>
                <div style={{ background:'var(--bg2)', border:'1px solid var(--b)', borderRadius:10, padding:16, fontSize:13, lineHeight:1.8 }}
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(generateResult) }} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}