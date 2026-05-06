'use client'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export default function PreviewPage() {
  const [repos, setRepos] = useState<any[]>([])
  const [repo, setRepo]   = useState('')
  const [html, setHtml]   = useState('')
  const [loading, setLoading] = useState(false)
  const [built, setBuilt] = useState(false)

  useEffect(() => { api('GET','/api/repos').then(r => { if(r.ok) setRepos(r.data) }) }, [])

  async function build() {
    if (!repo) return
    setLoading(true); setBuilt(false)
    const r = await api('POST', `/api/preview/build/${repo}`, {})
    if (r.ok && r.data.html) { setHtml(r.data.html); setBuilt(true) }
    setLoading(false)
  }

  return (
    <div style={{display:'flex',flexDirection:'column',height:'calc(100vh - 86px)',margin:-14}}>
      <div style={{padding:'8px 14px',borderBottom:'1px solid var(--b)',background:'var(--bg2)',display:'flex',gap:8,alignItems:'center',flexShrink:0}}>
        <select value={repo} onChange={e=>setRepo(e.target.value)} style={{width:200,padding:'5px 8px',fontSize:11}}>
          <option value="">Select repo...</option>
          {repos.map(r=><option key={r.name} value={r.name}>{r.name}</option>)}
        </select>
        <button className="btn btn-pri btn-sm" onClick={build} disabled={loading||!repo}>{loading?'Building...':'▶ Preview'}</button>
        {built && html && <button className="btn btn-sm" onClick={() => {const w=window.open('about:blank');w?.document.write(html)}}>Open in Tab ↗</button>}
        <span style={{fontSize:10,color:'var(--t3)',marginLeft:'auto'}}>Live preview of pushed HTML file</span>
      </div>
      {html && built ? (
        <iframe srcDoc={html} style={{flex:1,border:'none',background:'#fff'}} title="Preview" />
      ) : (
        <div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',color:'var(--t3)'}}>
          <div style={{textAlign:'center'}}><div style={{fontSize:48,marginBottom:12}}>👁</div><div style={{fontSize:14,fontWeight:600,marginBottom:6}}>Live Preview</div><div style={{fontSize:12}}>Select a repo and click Preview to see its HTML file</div></div>
        </div>
      )}
    </div>
  )
}
