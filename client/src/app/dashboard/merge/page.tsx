'use client'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export default function MergePage() {
  const [sessions, setSessions] = useState<any[]>([])
  const [loading, setLoading]   = useState(true)
  const [prog, setProg]         = useState('')
  const [desc, setDesc]         = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    api('GET', '/api/merge/sessions').then(r => { if(r.ok) setSessions(r.data); setLoading(false) })
  }, [])

  async function create() {
    if (!prog.trim()) return
    setCreating(true)
    const r = await api('POST', '/api/merge/sessions', { program: prog, description: desc })
    if (r.ok) { setSessions(p => [r.data, ...p]); setProg(''); setDesc('') }
    setCreating(false)
  }

  const statusColor: Record<string,string> = { active:'var(--grn)', pending:'var(--amb)', complete:'#7c8296', error:'var(--red)' }

  return (
    <div>
      <div style={{fontSize:14,fontWeight:700,marginBottom:14}}>🔀 Merge Engine</div>
      <div className="card" style={{maxWidth:500,marginBottom:14}}>
        <div style={{fontSize:12,fontWeight:700,marginBottom:10}}>New Merge Session</div>
        <div style={{marginBottom:8}}><label style={{fontSize:11,color:'var(--t2)',display:'block',marginBottom:4}}>Program name</label>
          <input value={prog} onChange={e=>setProg(e.target.value)} placeholder="pom-browser" /></div>
        <div style={{marginBottom:12}}><label style={{fontSize:11,color:'var(--t2)',display:'block',marginBottom:4}}>Description</label>
          <input value={desc} onChange={e=>setDesc(e.target.value)} placeholder="What are you merging?" /></div>
        <button className="btn btn-pri" onClick={create} disabled={creating||!prog}>{creating?'Creating...':'Create Session'}</button>
      </div>
      {loading ? <div style={{color:'var(--t3)'}}>Loading...</div> :
        !sessions.length ? <div className="card" style={{textAlign:'center',padding:30,color:'var(--t3)'}}>No merge sessions yet</div> : (
        <div className="card" style={{padding:0,overflow:'hidden'}}>
          <table><thead><tr><th>Program</th><th>Description</th><th>Status</th><th>Files</th><th>Created</th></tr></thead>
            <tbody>{sessions.map(s => (
              <tr key={s.id}>
                <td style={{fontWeight:600,fontFamily:'monospace',fontSize:11}}>{s.program}</td>
                <td style={{fontSize:11,color:'var(--t2)'}}>{s.description||'—'}</td>
                <td><span style={{fontSize:9,fontWeight:700,color:statusColor[s.status]||'var(--t3)'}}>{s.status}</span></td>
                <td style={{fontFamily:'monospace'}}>{s.file_count||0}</td>
                <td style={{fontSize:10,color:'var(--t3)'}}>{new Date(s.created_at).toLocaleString()}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}
