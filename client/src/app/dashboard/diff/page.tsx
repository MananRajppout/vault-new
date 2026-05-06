'use client'
import { useState } from 'react'

export default function DiffPage() {
  const [oldCode, setOld] = useState('')
  const [newCode, setNew] = useState('')
  const [result, setResult] = useState<any[]>([])

  function compute() {
    const o = oldCode.split('\n'), n = newCode.split('\n')
    const rows = []
    const max = Math.max(o.length, n.length)
    for (let i=0; i<max; i++) {
      if (o[i]===undefined) rows.push({type:'added',old:'',new:n[i],line:i+1})
      else if (n[i]===undefined) rows.push({type:'removed',old:o[i],new:'',line:i+1})
      else if (o[i]!==n[i]) rows.push({type:'changed',old:o[i],new:n[i],line:i+1})
      else rows.push({type:'same',old:o[i],new:n[i],line:i+1})
    }
    setResult(rows)
  }

  function acceptAll() { setOld(newCode); setResult([]) }
  function rejectAll() { setNew(oldCode); setResult([]) }

  const changed = result.filter(r=>r.type!=='same')

  return (
    <div>
      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:14}}>
        <div style={{flex:1,fontSize:14,fontWeight:700}}>🔍 Visual Diff</div>
        <button className="btn btn-pri" onClick={compute}>Compare →</button>
        {result.length>0 && <><button className="btn btn-grn btn-sm" onClick={acceptAll}>✅ Accept All</button><button className="btn btn-red btn-sm" onClick={rejectAll}>❌ Reject All</button><span style={{fontSize:11,color:'var(--t3)'}}>{changed.length} changes</span></>}
      </div>
      {result.length===0 ? (
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,height:'calc(100vh - 140px)'}}>
          <div style={{display:'flex',flexDirection:'column'}}>
            <div style={{fontSize:11,fontWeight:700,color:'var(--red)',marginBottom:6}}>OLD VERSION</div>
            <textarea value={oldCode} onChange={e=>setOld(e.target.value)} placeholder="Paste old code here..."
              style={{flex:1,background:'#1a0a0a',color:'#e2e4ed',border:'1px solid #ef444430',borderRadius:8,fontFamily:'monospace',fontSize:12,padding:12,resize:'none',outline:'none'}}/>
          </div>
          <div style={{display:'flex',flexDirection:'column'}}>
            <div style={{fontSize:11,fontWeight:700,color:'var(--grn)',marginBottom:6}}>NEW VERSION</div>
            <textarea value={newCode} onChange={e=>setNew(e.target.value)} placeholder="Paste new code here..."
              style={{flex:1,background:'#0a1a0a',color:'#e2e4ed',border:'1px solid #22c55e30',borderRadius:8,fontFamily:'monospace',fontSize:12,padding:12,resize:'none',outline:'none'}}/>
          </div>
        </div>
      ) : (
        <div style={{border:'1px solid var(--b)',borderRadius:8,overflow:'hidden'}}>
          <div style={{display:'grid',gridTemplateColumns:'36px 1fr 72px 1fr',background:'var(--bg2)',borderBottom:'1px solid var(--b)',fontSize:9,fontWeight:700,color:'var(--t3)',textTransform:'uppercase'}}>
            <div style={{padding:'6px 8px'}}>#</div>
            <div style={{padding:'6px 8px',borderLeft:'1px solid var(--b)',color:'var(--red)'}}>Old</div>
            <div style={{padding:'6px 8px',borderLeft:'1px solid var(--b)'}}></div>
            <div style={{padding:'6px 8px',borderLeft:'1px solid var(--b)',color:'var(--grn)'}}>New</div>
          </div>
          <div style={{maxHeight:'calc(100vh - 200px)',overflowY:'auto'}}>
          {result.map((r,i) => {
            const bg = r.type==='added'?'#0a1a0a':r.type==='removed'?'#1a0a0a':r.type==='changed'?'#1a1200':'transparent'
            const oc = r.type==='removed'?'#ef4444':r.type==='changed'?'#f59e0b':'var(--t2)'
            const nc = r.type==='added'?'#22c55e':r.type==='changed'?'#22c55e':'var(--t2)'
            return (
              <div key={i} style={{display:'grid',gridTemplateColumns:'36px 1fr 72px 1fr',background:bg,borderBottom:'1px solid #ffffff05'}}>
                <div style={{padding:'2px 8px',fontSize:9,color:'var(--t3)',fontFamily:'monospace',borderRight:'1px solid var(--b)'}}>{r.line}</div>
                <div style={{padding:'2px 10px',fontFamily:'monospace',fontSize:11,color:oc,borderRight:'1px solid var(--b)',whiteSpace:'pre-wrap',wordBreak:'break-all'}}>{r.type==='removed'&&<span style={{color:'var(--red)'}}>- </span>}{r.old}</div>
                <div style={{padding:'2px 4px',borderRight:'1px solid var(--b)',display:'flex',gap:3,alignItems:'center',justifyContent:'center'}}>
                  {r.type!=='same'&&<><button onClick={()=>setResult(p=>p.map((x,xi)=>xi===i?{...x,type:'same',old:x.new}:x))} style={{background:'#22c55e20',border:'1px solid #22c55e40',borderRadius:3,color:'var(--grn)',cursor:'pointer',fontSize:9,padding:'1px 4px'}}>✓</button><button onClick={()=>setResult(p=>p.map((x,xi)=>xi===i?{...x,type:'same',new:x.old}:x))} style={{background:'#ef444420',border:'1px solid #ef444440',borderRadius:3,color:'var(--red)',cursor:'pointer',fontSize:9,padding:'1px 4px'}}>✕</button></>}
                </div>
                <div style={{padding:'2px 10px',fontFamily:'monospace',fontSize:11,color:nc,whiteSpace:'pre-wrap',wordBreak:'break-all'}}>{r.type==='added'&&<span style={{color:'var(--grn)'}}>+ </span>}{r.new}</div>
              </div>
            )
          })}
          </div>
        </div>
      )}
    </div>
  )
}
