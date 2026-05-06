'use client'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export default function FilesPage() {
  const [repos, setRepos]   = useState<any[]>([])
  const [repo, setRepo]     = useState('')
  const [files, setFiles]   = useState<Record<string,string>>({})
  const [active, setActive] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => { api('GET','/api/repos').then(r => { if(r.ok) setRepos(r.data) }) }, [])

  async function loadFiles(name: string) {
    setRepo(name); setLoading(true); setActive('')
    const r = await api('GET', `/api/log/${name}`)
    if (r.ok) setFiles(r.data.files || {})
    setLoading(false)
  }

  const fileNames = Object.keys(files)
  const EXT_COLOR: Record<string,string> = {'.js':'#f7df1e','.ts':'#3178c6','.tsx':'#61dafb','.jsx':'#61dafb','.css':'#1572b6','.html':'#e34f26','.json':'#7c8296','.md':'#ffffff'}

  return (
    <div style={{display:'flex',height:'calc(100vh - 86px)',overflow:'hidden',margin:-14}}>
      <div style={{width:240,flexShrink:0,borderRight:'1px solid var(--b)',display:'flex',flexDirection:'column',background:'var(--bg2)'}}>
        <div style={{padding:8,borderBottom:'1px solid var(--b)'}}>
          <select value={repo} onChange={e=>loadFiles(e.target.value)} style={{width:'100%',padding:'6px 8px',fontSize:11}}>
            <option value="">Select repo...</option>
            {repos.map(r=><option key={r.name} value={r.name}>{r.name}</option>)}
          </select>
        </div>
        <div style={{flex:1,overflowY:'auto'}}>
          {loading ? <div style={{padding:20,textAlign:'center',color:'var(--t3)',fontSize:11}}>Loading...</div> :
            fileNames.map(f => (
              <div key={f} onClick={()=>setActive(f)} style={{padding:'6px 10px',cursor:'pointer',fontSize:10,fontFamily:'monospace',
                background:active===f?'#4f6ef718':'transparent',borderLeft:`2px solid ${active===f?'var(--acc)':'transparent'}`,
                overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:6}}>
                <span style={{color:EXT_COLOR[f.slice(f.lastIndexOf('.'))]||'var(--t3)',flexShrink:0,fontSize:9}}>{f.slice(f.lastIndexOf('.')||0)||'file'}</span>
                <span style={{overflow:'hidden',textOverflow:'ellipsis'}}>{f}</span>
              </div>
            ))
          }
          {!loading && !fileNames.length && repo && <div style={{padding:20,textAlign:'center',color:'var(--t3)',fontSize:11}}>No files — push code first</div>}
        </div>
      </div>
      <div style={{flex:1,display:'flex',flexDirection:'column',overflow:'hidden'}}>
        {active && files[active] ? (
          <>
            <div style={{padding:'8px 14px',borderBottom:'1px solid var(--b)',background:'var(--bg2)',fontSize:11,fontFamily:'monospace',color:'var(--a2)'}}>{repo}/{active}</div>
            <pre style={{flex:1,margin:0,padding:16,overflowY:'auto',background:'#0d1117',color:'#e2e4ed',fontSize:12,lineHeight:1.7,fontFamily:'monospace',whiteSpace:'pre-wrap',wordBreak:'break-word'}}>{files[active]}</pre>
          </>
        ) : (
          <div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',color:'var(--t3)'}}>
            <div style={{textAlign:'center'}}><div style={{fontSize:48,marginBottom:12}}>📁</div><div>Select a file to view</div></div>
          </div>
        )}
      </div>
    </div>
  )
}
