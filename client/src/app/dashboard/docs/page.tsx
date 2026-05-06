'use client'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

const CAT_COLORS: Record<string,string> = {
  review:'#ef4444', memory:'#4f6ef7', roles:'#a855f7', efficiency:'#22c55e',
  workflow:'#f59e0b', agents:'#d97706', knowledge:'#06b6d4', graph:'#8b5cf6',
  general:'#7c8296'
}

export default function DocsPage() {
  const [skills, setSkills]   = useState<any[]>([])
  const [cats, setCats]       = useState<any[]>([])
  const [filter, setFilter]   = useState('')
  const [search, setSearch]   = useState('')
  const [loading, setLoading] = useState(true)
  const [showNew, setShowNew] = useState(false)
  const [form, setForm]       = useState({ title:'', category:'general', description:'', prompt:'' })
  const [selected, setSelected] = useState<any>(null)
  const [seeded, setSeeded]   = useState(false)

  useEffect(() => { loadAll() }, [])

  async function loadAll() {
    setLoading(true)
    const [sr, cr] = await Promise.all([
      api('GET', '/api/skills'),
      api('GET', '/api/skills/categories')
    ])
    if (sr.ok) setSkills(sr.data)
    if (cr.ok) setCats(cr.data)
    setLoading(false)
  }

  async function seed() {
    const r = await api('POST', '/api/skills/seed', {})
    if (r.ok) { setSeeded(true); loadAll() }
  }

  async function addSkill() {
    if (!form.title) return
    const r = await api('POST', '/api/skills', form)
    if (r.ok) { setSkills(p => [r.data, ...p]); setShowNew(false); setForm({ title:'', category:'general', description:'', prompt:'' }) }
  }

  async function deleteSkill(id: string) {
    await api('DELETE', `/api/skills/${id}`)
    setSkills(p => p.filter(s => s.id !== id))
  }

  const filtered = skills.filter(s => {
    if (filter && s.category !== filter) return false
    if (search && !s.title.toLowerCase().includes(search.toLowerCase()) && !s.description?.toLowerCase().includes(search.toLowerCase())) return false
    return true
  })

  return (
    <div>
      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:14}}>
        <div style={{flex:1}}>
          <div style={{fontSize:14,fontWeight:700}}>📚 Skill Catalog</div>
          <div style={{fontSize:11,color:'var(--t3)'}}>All POM Vault plugins and AI skills in one place</div>
        </div>
        <button className="btn btn-sm" onClick={seed}>⚡ Load Default Skills</button>
        <button className="btn btn-pri btn-sm" onClick={() => setShowNew(!showNew)}>+ Add Skill</button>
      </div>

      {/* Category filter */}
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:12}}>
        <span onClick={() => setFilter('')} style={{padding:'3px 12px',borderRadius:99,fontSize:11,fontWeight:600,cursor:'pointer',background:!filter?'var(--acc)':'var(--bg3)',color:!filter?'#fff':'var(--t2)',border:`1px solid ${!filter?'var(--acc)':'var(--b)'}`}}>All ({skills.length})</span>
        {cats.map(c => (
          <span key={c.category} onClick={() => setFilter(filter===c.category?'':c.category)} style={{
            padding:'3px 12px',borderRadius:99,fontSize:11,fontWeight:600,cursor:'pointer',
            background:filter===c.category?(CAT_COLORS[c.category]||'#7c8296'):'var(--bg3)',
            color:filter===c.category?'#fff':'var(--t2)',
            border:`1px solid ${filter===c.category?(CAT_COLORS[c.category]||'#7c8296'):'var(--b)'}`
          }}>{c.category} ({c.count})</span>
        ))}
        <input placeholder="Search..." value={search} onChange={e => setSearch(e.target.value)}
          style={{marginLeft:'auto',width:180,padding:'3px 10px',fontSize:11}} />
      </div>

      {showNew && (
        <div className="card" style={{marginBottom:14,maxWidth:500}}>
          <div style={{fontSize:12,fontWeight:700,marginBottom:10}}>New Skill</div>
          <div style={{marginBottom:8}}><input placeholder="Skill title" value={form.title} onChange={e => setForm(p=>({...p,title:e.target.value}))} /></div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:8}}>
            <select value={form.category} onChange={e => setForm(p=>({...p,category:e.target.value}))}>
              {['general','review','memory','roles','efficiency','workflow','agents','knowledge','graph'].map(c => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div style={{marginBottom:8}}><textarea rows={2} placeholder="Description" value={form.description} onChange={e => setForm(p=>({...p,description:e.target.value}))} /></div>
          <div style={{marginBottom:10}}><textarea rows={2} placeholder="How to use it / prompt" value={form.prompt} onChange={e => setForm(p=>({...p,prompt:e.target.value}))} /></div>
          <div style={{display:'flex',gap:6}}>
            <button className="btn btn-pri btn-sm" onClick={addSkill}>Save</button>
            <button className="btn btn-sm" onClick={() => setShowNew(false)}>Cancel</button>
          </div>
        </div>
      )}

      {loading ? <div style={{color:'var(--t3)'}}>Loading...</div> :
        !filtered.length ? (
          <div className="card" style={{textAlign:'center',padding:40}}>
            <div style={{fontSize:40,marginBottom:12}}>📚</div>
            <div style={{fontSize:14,fontWeight:600,marginBottom:8}}>No skills yet</div>
            <button className="btn btn-pri" onClick={seed}>⚡ Load Default Skills</button>
          </div>
        ) : (
          <div className="g3">
            {filtered.map(s => {
              const color = CAT_COLORS[s.category] || '#7c8296'
              const tags  = Array.isArray(s.tags) ? s.tags : JSON.parse(s.tags||'[]')
              return (
                <div key={s.id} className="card" style={{borderTop:`3px solid ${color}`,cursor:'pointer'}} onClick={() => setSelected(selected?.id===s.id?null:s)}>
                  <div style={{display:'flex',alignItems:'flex-start',gap:8,marginBottom:8}}>
                    <div style={{flex:1}}>
                      <div style={{fontSize:12,fontWeight:700,marginBottom:3}}>{s.title}</div>
                      <span style={{fontSize:9,padding:'1px 7px',borderRadius:99,background:color+'20',color,border:`1px solid ${color}30`}}>{s.category}</span>
                    </div>
                    <button onClick={e => { e.stopPropagation(); deleteSkill(s.id) }} style={{background:'none',border:'none',cursor:'pointer',color:'var(--t3)',fontSize:12}}>🗑️</button>
                  </div>
                  <div style={{fontSize:11,color:'var(--t2)',lineHeight:1.7,marginBottom:8}}>{s.description}</div>
                  {selected?.id===s.id && s.prompt && (
                    <div style={{background:'var(--bg3)',borderRadius:7,padding:10,marginBottom:8}}>
                      <div style={{fontSize:10,fontWeight:700,color:'var(--t3)',marginBottom:4}}>HOW TO USE:</div>
                      <div style={{fontSize:11,color:'var(--t2)',lineHeight:1.7,fontFamily:'monospace'}}>{s.prompt}</div>
                    </div>
                  )}
                  {tags.length > 0 && (
                    <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>
                      {tags.map((t:string) => <span key={t} style={{fontSize:9,padding:'1px 6px',borderRadius:4,background:'var(--bg3)',color:'var(--t3)',border:'1px solid var(--b)'}}>{t}</span>)}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )
      }
    </div>
  )
}
