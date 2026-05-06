'use client'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export default function GraphPage() {
  const [repos, setRepos]       = useState<any[]>([])
  const [selectedRepo, setSelected] = useState('')
  const [graphData, setGraphData]   = useState<any>(null)
  const [scanning, setScanning]     = useState(false)
  const [loading, setLoading]       = useState(false)
  const [filter, setFilter]         = useState('')

  useEffect(() => {
    api('GET', '/api/repos').then(r => { if(r.ok) setRepos(r.data) })
  }, [])

  async function scan() {
    if (!selectedRepo) return
    setScanning(true)
    await api('POST', `/api/graph/scan/${selectedRepo}`, {})
    // Poll for results
    let attempts = 0
    const poll = setInterval(async () => {
      attempts++
      const r = await api('GET', `/api/graph/${selectedRepo}`)
      if (r.ok && r.data.scanned) {
        setGraphData(r.data)
        setScanning(false)
        clearInterval(poll)
      }
      if (attempts > 20) { setScanning(false); clearInterval(poll) }
    }, 2000)
  }

  async function loadGraph(repo: string) {
    setSelected(repo); setLoading(true)
    const r = await api('GET', `/api/graph/${repo}`)
    if (r.ok) setGraphData(r.data.scanned ? r.data : null)
    setLoading(false)
  }

  async function copyReport() {
    if (!selectedRepo) return
    const r = await api('GET', `/api/graph/${selectedRepo}/report`)
    if (r.ok && r.data.report) {
      navigator.clipboard.writeText(r.data.report)
      alert('✅ CLAUDE.md copied to clipboard — paste into your Claude session')
    }
  }

  const nodes    = graphData?.nodes || []
  const edges    = graphData?.edges || []
  const godNodes = graphData?.godNodes || []
  const filtered = filter
    ? nodes.filter((n: any) => n.path.includes(filter) || n.ext === filter)
    : nodes

  const EXT_COLORS: Record<string,string> = {
    '.js':'#f7df1e','.ts':'#3178c6','.tsx':'#61dafb','.jsx':'#61dafb',
    '.py':'#3572A5','.go':'#00ADD8','.css':'#1572b6','.html':'#e34f26','.md':'#ffffff'
  }

  return (
    <div>
      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:14}}>
        <div style={{flex:1}}>
          <div style={{fontSize:14,fontWeight:700}}>🔗 Codebase Graph</div>
          <div style={{fontSize:11,color:'var(--t3)'}}>Visual map of how your files connect — inspired by Graphify</div>
        </div>
        {graphData?.scanned && <button className="btn btn-grn btn-sm" onClick={copyReport}>📋 Copy CLAUDE.md</button>}
        <button className="btn btn-pri btn-sm" onClick={scan} disabled={!selectedRepo||scanning}>
          {scanning ? '⚙️ Scanning...' : '⚡ Scan Repo'}
        </button>
      </div>

      {/* Repo selector */}
      <div style={{display:'flex',gap:8,marginBottom:14,alignItems:'center'}}>
        <select value={selectedRepo} onChange={e => { setSelected(e.target.value); if(e.target.value) loadGraph(e.target.value) }}
          style={{flex:1,maxWidth:300}}>
          <option value="">Select a repo to graph...</option>
          {repos.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
        </select>
        {graphData?.scan && (
          <span style={{fontSize:11,color:'var(--t3)'}}>
            Last scanned: {new Date(graphData.scan.scanned_at).toLocaleString()}
          </span>
        )}
      </div>

      {scanning && (
        <div className="card" style={{textAlign:'center',padding:30}}>
          <div style={{fontSize:32,marginBottom:8,animation:'spin 2s linear infinite',display:'inline-block'}}>⚙️</div>
          <div style={{fontSize:13,fontWeight:600}}>Scanning {selectedRepo}...</div>
          <div style={{fontSize:11,color:'var(--t3)',marginTop:4}}>Reading files, extracting relationships, building graph</div>
        </div>
      )}

      {!scanning && graphData?.scanned && (
        <>
          {/* Stats */}
          <div className="g4" style={{marginBottom:14}}>
            <div className="stat"><div className="sv" style={{color:'var(--acc)'}}>{nodes.length}</div><div className="sl">Files</div></div>
            <div className="stat"><div className="sv" style={{color:'var(--grn)'}}>{edges.length}</div><div className="sl">Connections</div></div>
            <div className="stat"><div className="sv" style={{color:'var(--red)'}}>{godNodes.length}</div><div className="sl">God Nodes</div></div>
            <div className="stat"><div className="sv" style={{color:'var(--amb)'}}>{Math.round(edges.length / Math.max(nodes.length,1) * 10)/10}</div><div className="sl">Avg Connections</div></div>
          </div>

          {/* God nodes */}
          {godNodes.length > 0 && (
            <div className="card" style={{marginBottom:14,borderColor:'#ef444430'}}>
              <div style={{fontSize:12,fontWeight:700,color:'var(--red)',marginBottom:10}}>⚡ God Nodes — Most Connected Files</div>
              <div style={{display:'flex',flexDirection:'column',gap:6}}>
                {godNodes.map((n: any) => (
                  <div key={n.id} style={{display:'flex',alignItems:'center',gap:10,padding:'6px 0',borderBottom:'1px solid var(--b)'}}>
                    <span style={{fontFamily:'monospace',fontSize:10,color:EXT_COLORS[n.ext]||'var(--t2)',background:'var(--bg3)',padding:'1px 6px',borderRadius:4,flexShrink:0}}>{n.ext}</span>
                    <span style={{fontSize:11,flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{n.path}</span>
                    <span style={{fontSize:10,color:'var(--t3)',flexShrink:0}}>{n.connections} connections</span>
                    <span style={{fontSize:10,color:'var(--t3)',flexShrink:0}}>{n.lines} lines</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* All files table */}
          <div className="card" style={{padding:0,overflow:'hidden'}}>
            <div style={{padding:'10px 14px',borderBottom:'1px solid var(--b)',display:'flex',alignItems:'center',gap:8}}>
              <span style={{fontSize:12,fontWeight:700,flex:1}}>All Files ({filtered.length})</span>
              <input placeholder="Filter by path or .ext" value={filter} onChange={e => setFilter(e.target.value)} style={{width:200,padding:'4px 8px',fontSize:11}} />
            </div>
            <div style={{maxHeight:400,overflowY:'auto'}}>
              <table>
                <thead><tr><th>File</th><th>Ext</th><th>Lines</th><th>Functions</th><th>Connections</th></tr></thead>
                <tbody>
                  {filtered.slice(0,100).map((n: any) => (
                    <tr key={n.id}>
                      <td style={{fontFamily:'monospace',fontSize:10,maxWidth:300,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}} title={n.path}>{n.path}</td>
                      <td><span style={{fontSize:9,color:EXT_COLORS[n.ext]||'var(--t2)',fontFamily:'monospace'}}>{n.ext}</span></td>
                      <td style={{fontFamily:'monospace',fontSize:11}}>{n.lines}</td>
                      <td style={{fontFamily:'monospace',fontSize:11}}>{n.functions}</td>
                      <td>
                        <div style={{display:'flex',alignItems:'center',gap:6}}>
                          <div style={{background:'var(--bg3)',borderRadius:99,height:4,width:60}}>
                            <div style={{height:4,borderRadius:99,width:Math.min(100,n.connections*10)+'%',background:n.connections>=5?'var(--red)':n.connections>=3?'var(--amb)':'var(--grn)'}}/>
                          </div>
                          <span style={{fontSize:10,color:'var(--t3)'}}>{n.connections}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {!scanning && !loading && !graphData?.scanned && selectedRepo && (
        <div className="card" style={{textAlign:'center',padding:40}}>
          <div style={{fontSize:40,marginBottom:12}}>🔗</div>
          <div style={{fontSize:14,fontWeight:600,marginBottom:8}}>No graph yet for {selectedRepo}</div>
          <div style={{fontSize:12,color:'var(--t2)',marginBottom:16}}>Click ⚡ Scan Repo to build the codebase graph</div>
          <button className="btn btn-pri" onClick={scan}>⚡ Scan Now</button>
        </div>
      )}

      {!selectedRepo && (
        <div style={{textAlign:'center',padding:60,color:'var(--t3)'}}>
          <div style={{fontSize:48,marginBottom:12}}>🔗</div>
          <div style={{fontSize:14,fontWeight:600,marginBottom:6}}>Select a repo to graph</div>
          <div style={{fontSize:12}}>Vault scans every file and maps how they connect to each other</div>
        </div>
      )}
    </div>
  )
}
