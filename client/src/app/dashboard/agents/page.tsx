'use client'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

const ROLE_PRESETS = [
  { role: 'ceo',      name: 'CEO Agent',       icon: '👔', color: '#a855f7', prompt: 'You are the CEO agent. Focus on strategy, priorities, and business decisions. Be concise and decisive.' },
  { role: 'engineer', name: 'Dev Agent',        icon: '⚙️', color: '#4f6ef7', prompt: 'You are a senior software engineer. Write clean, production-ready code with full error handling.' },
  { role: 'qa',       name: 'QA Agent',         icon: '🧪', color: '#22c55e', prompt: 'You are a QA engineer. Find bugs, edge cases, and security vulnerabilities. Think like an attacker.' },
  { role: 'security', name: 'Security Agent',   icon: '🔐', color: '#ef4444', prompt: 'You are a security engineer. Review for vulnerabilities, auth flaws, and data exposure.' },
  { role: 'designer', name: 'Designer Agent',   icon: '🎨', color: '#ec4899', prompt: 'You are a senior UX/UI designer. Focus on user experience, accessibility, and clean interfaces.' },
]

export default function AgentsPage() {
  const [agents, setAgents]     = useState<any[]>([])
  const [tasks, setTasks]       = useState<any[]>([])
  const [view, setView]         = useState<'list'|'new'|'task'|'profile'>('list')
  const [selected, setSelected] = useState<any>(null)
  const [loading, setLoading]   = useState(true)
  const [form, setForm]         = useState({ name:'', role:'engineer', system_prompt:'', monthly_token_budget:'', parent_id:'' })
  const [taskForm, setTaskForm] = useState({ instruction:'', repo:'', priority:'normal' })
  const [saving, setSaving]     = useState(false)
  const [agentTasks, setAgentTasks] = useState<any[]>([])

  useEffect(() => { loadAgents() }, [])

  async function loadAgents() {
    setLoading(true)
    const r = await api('GET', '/api/agents')
    if (r.ok) setAgents(r.data)
    setLoading(false)
  }

  async function createAgent() {
    if (!form.name) return
    setSaving(true)
    const preset = ROLE_PRESETS.find(p => p.role === form.role)
    const r = await api('POST', '/api/agents', {
      name: form.name, role: form.role,
      system_prompt: form.system_prompt || preset?.prompt,
      monthly_token_budget: form.monthly_token_budget ? parseInt(form.monthly_token_budget) : null,
      parent_id: form.parent_id || null
    })
    if (r.ok) { loadAgents(); setView('list'); setForm({ name:'', role:'engineer', system_prompt:'', monthly_token_budget:'', parent_id:'' }) }
    setSaving(false)
  }

  async function openProfile(agent: any) {
    setSelected(agent); setView('profile')
    const r = await api('GET', `/api/agents/${agent.id}/tasks`)
    if (r.ok) setAgentTasks(r.data)
  }

  async function assignTask() {
    if (!taskForm.instruction || !selected) return
    setSaving(true)
    const r = await api('POST', `/api/agents/${selected.id}/assign`, taskForm)
    if (r.ok) {
      setTaskForm({ instruction:'', repo:'', priority:'normal' })
      setTimeout(() => openProfile(selected), 2000)
    }
    setSaving(false)
  }

  async function toggleStatus(agent: any) {
    const newStatus = agent.status === 'active' ? 'paused' : 'active'
    await api('PATCH', `/api/agents/${agent.id}`, { status: newStatus })
    setAgents(p => p.map(a => a.id === agent.id ? {...a, status: newStatus} : a))
  }

  async function deleteAgent(id: string) {
    if (!confirm('Delete this agent?')) return
    await api('DELETE', `/api/agents/${id}`)
    setAgents(p => p.filter(a => a.id !== id))
    setView('list')
  }

  const statusColor: Record<string,string> = { active:'var(--grn)', paused:'var(--amb)', stopped:'var(--red)' }
  const taskStatusColor: Record<string,string> = { pending:'var(--amb)', running:'#4f6ef7', completed:'var(--grn)', failed:'var(--red)' }

  if (loading) return <div style={{color:'var(--t3)',padding:20}}>Loading agents...</div>

  // ── NEW AGENT FORM ─────────────────────────────────────────────────
  if (view === 'new') return (
    <div>
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:14}}>
        <button className="btn btn-sm" onClick={() => setView('list')}>← Agents</button>
        <span style={{fontSize:14,fontWeight:700}}>+ New Agent</span>
      </div>
      <div className="card" style={{maxWidth:520}}>
        <div style={{marginBottom:12}}>
          <label style={{fontSize:11,color:'var(--t2)',display:'block',marginBottom:4}}>Agent Name</label>
          <input placeholder="Security Reviewer, Code Writer..." value={form.name} onChange={e => setForm(p=>({...p,name:e.target.value}))} />
        </div>
        <div style={{marginBottom:12}}>
          <label style={{fontSize:11,color:'var(--t2)',display:'block',marginBottom:4}}>Role</label>
          <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:8}}>
            {ROLE_PRESETS.map(p => (
              <button key={p.role} onClick={() => setForm(prev=>({...prev,role:p.role,system_prompt:p.prompt}))} style={{
                padding:'5px 10px',borderRadius:7,border:`1px solid ${form.role===p.role?p.color:'var(--b)'}`,
                background:form.role===p.role?p.color+'20':'transparent',
                color:form.role===p.role?p.color:'var(--t2)',cursor:'pointer',fontSize:11,fontFamily:'inherit'
              }}>{p.icon} {p.name}</button>
            ))}
          </div>
        </div>
        <div style={{marginBottom:12}}>
          <label style={{fontSize:11,color:'var(--t2)',display:'block',marginBottom:4}}>System Prompt (auto-filled from role)</label>
          <textarea rows={4} value={form.system_prompt} onChange={e => setForm(p=>({...p,system_prompt:e.target.value}))} style={{lineHeight:1.7}} />
        </div>
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:14}}>
          <div>
            <label style={{fontSize:11,color:'var(--t2)',display:'block',marginBottom:4}}>Monthly Token Budget (0 = unlimited)</label>
            <input type="number" placeholder="e.g. 50000" value={form.monthly_token_budget} onChange={e => setForm(p=>({...p,monthly_token_budget:e.target.value}))} />
          </div>
          <div>
            <label style={{fontSize:11,color:'var(--t2)',display:'block',marginBottom:4}}>Reports To (parent agent, optional)</label>
            <select value={form.parent_id} onChange={e => setForm(p=>({...p,parent_id:e.target.value}))}>
              <option value="">None (top level)</option>
              {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        </div>
        <div style={{display:'flex',gap:8}}>
          <button className="btn btn-pri" onClick={createAgent} disabled={saving}>{saving?'Creating...':'Create Agent'}</button>
          <button className="btn" onClick={() => setView('list')}>Cancel</button>
        </div>
      </div>
    </div>
  )

  // ── AGENT PROFILE ──────────────────────────────────────────────────
  if (view === 'profile' && selected) {
    const preset = ROLE_PRESETS.find(p => p.role === selected.role)
    const color  = preset?.color || '#7c8296'
    const pct    = selected.monthly_token_budget
      ? Math.min(100, Math.round((selected.tokens_this_month / selected.monthly_token_budget) * 100))
      : 0
    return (
      <div>
        <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:14}}>
          <button className="btn btn-sm" onClick={() => setView('list')}>← Agents</button>
          <span style={{fontSize:14,fontWeight:700}}>{preset?.icon} {selected.name}</span>
        </div>
        <div className="card" style={{borderColor:color+'40',marginBottom:14}}>
          <div style={{display:'flex',alignItems:'center',gap:12,marginBottom:12}}>
            <div style={{width:48,height:48,borderRadius:12,background:color+'20',border:`1px solid ${color}40`,display:'flex',alignItems:'center',justifyContent:'center',fontSize:22}}>{preset?.icon||'🤖'}</div>
            <div style={{flex:1}}>
              <div style={{fontSize:16,fontWeight:700,marginBottom:2}}>{selected.name}</div>
              <div style={{display:'flex',gap:6,alignItems:'center'}}>
                <span className="badge" style={{background:color+'20',color,borderColor:color+'30'}}>{selected.role}</span>
                <span style={{fontSize:10,fontWeight:700,color:statusColor[selected.status]||'var(--t3)'}}>{selected.status}</span>
              </div>
            </div>
            <div style={{display:'flex',gap:6}}>
              <button className="btn btn-sm" onClick={() => toggleStatus(selected)}>{selected.status==='active'?'⏸ Pause':'▶ Resume'}</button>
              <button className="btn btn-red btn-sm" onClick={() => deleteAgent(selected.id)}>Delete</button>
            </div>
          </div>
          {selected.monthly_token_budget && (
            <div style={{marginBottom:10}}>
              <div style={{display:'flex',justifyContent:'space-between',fontSize:11,color:'var(--t2)',marginBottom:5}}>
                <span>Monthly Budget</span>
                <span style={{color:pct>80?'var(--red)':'var(--t2)'}}>{selected.tokens_this_month?.toLocaleString()} / {selected.monthly_token_budget?.toLocaleString()} tokens ({pct}%)</span>
              </div>
              <div style={{background:'var(--bg3)',borderRadius:99,height:6}}>
                <div style={{height:6,borderRadius:99,width:pct+'%',background:pct>80?'var(--red)':pct>60?'var(--amb)':'var(--grn)',transition:'width .3s'}}/>
              </div>
            </div>
          )}
          <div style={{fontSize:11,color:'var(--t3)',background:'var(--bg3)',borderRadius:7,padding:10,lineHeight:1.7}}>{selected.system_prompt}</div>
        </div>

        {/* Assign task */}
        <div className="card" style={{marginBottom:14}}>
          <div style={{fontSize:12,fontWeight:700,marginBottom:10}}>Assign Task</div>
          <textarea rows={3} value={taskForm.instruction} onChange={e => setTaskForm(p=>({...p,instruction:e.target.value}))}
            placeholder="Describe what this agent should do..." style={{marginBottom:8,lineHeight:1.7}} />
          <div style={{display:'flex',gap:8}}>
            <input placeholder="Repo (optional)" value={taskForm.repo} onChange={e => setTaskForm(p=>({...p,repo:e.target.value}))} style={{flex:1}} />
            <select value={taskForm.priority} onChange={e => setTaskForm(p=>({...p,priority:e.target.value}))} style={{width:120}}>
              <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option>
            </select>
            <button className="btn btn-pri" onClick={assignTask} disabled={saving||!taskForm.instruction}>{saving?'Queuing...':'▶ Assign'}</button>
          </div>
        </div>

        {/* Task history */}
        <div className="card" style={{padding:0,overflow:'hidden'}}>
          <div style={{padding:'10px 14px',borderBottom:'1px solid var(--b)',fontSize:12,fontWeight:700}}>Task History ({agentTasks.length})</div>
          {!agentTasks.length ? <div style={{padding:20,textAlign:'center',color:'var(--t3)',fontSize:11}}>No tasks yet</div> :
            agentTasks.map(t => (
              <div key={t.id} style={{padding:'10px 14px',borderBottom:'1px solid var(--b)'}}>
                <div style={{display:'flex',alignItems:'flex-start',gap:8}}>
                  <span style={{fontSize:9,fontWeight:700,color:taskStatusColor[t.status]||'var(--t3)',padding:'2px 7px',borderRadius:99,background:(taskStatusColor[t.status]||'#7c8296')+'15',border:`1px solid ${(taskStatusColor[t.status]||'#7c8296')}30`,flexShrink:0}}>{t.status}</span>
                  <div style={{flex:1}}>
                    <div style={{fontSize:11,fontWeight:600,marginBottom:3}}>{t.instruction.slice(0,80)}</div>
                    <div style={{fontSize:10,color:'var(--t3)'}}>{new Date(t.created_at).toLocaleString()} · {t.tokens_used||0} tokens</div>
                    {t.result && <div style={{fontSize:11,color:'var(--t2)',marginTop:6,background:'var(--bg3)',borderRadius:6,padding:8,lineHeight:1.7}}>{t.result.slice(0,300)}{t.result.length>300?'...':''}</div>}
                  </div>
                </div>
              </div>
            ))
          }
        </div>
      </div>
    )
  }

  // ── AGENT LIST ─────────────────────────────────────────────────────
  return (
    <div>
      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:14}}>
        <div style={{flex:1}}>
          <div style={{fontSize:14,fontWeight:700}}>🤖 Agent Org Chart</div>
          <div style={{fontSize:11,color:'var(--t3)'}}>Named agents with roles, budgets, and task queues</div>
        </div>
        <button className="btn btn-pri" onClick={() => setView('new')}>+ New Agent</button>
      </div>

      <div className="g4" style={{marginBottom:14}}>
        <div className="stat"><div className="sv" style={{color:'var(--grn)'}}>{agents.filter(a=>a.status==='active').length}</div><div className="sl">Active</div></div>
        <div className="stat"><div className="sv" style={{color:'var(--amb)'}}>{agents.filter(a=>a.status==='paused').length}</div><div className="sl">Paused</div></div>
        <div className="stat"><div className="sv" style={{color:'var(--acc)'}}>{agents.length}</div><div className="sl">Total Agents</div></div>
        <div className="stat"><div className="sv" style={{color:'var(--pur)'}}>{agents.filter(a=>a.monthly_token_budget).length}</div><div className="sl">With Budget</div></div>
      </div>

      {!agents.length ? (
        <div className="card" style={{textAlign:'center',padding:48}}>
          <div style={{fontSize:48,marginBottom:12}}>🤖</div>
          <div style={{fontSize:14,fontWeight:600,marginBottom:8}}>No agents yet</div>
          <div style={{fontSize:12,color:'var(--t2)',marginBottom:16,lineHeight:1.8}}>
            Create named AI agents with specific roles.<br/>CEO → Developer → QA hierarchy like a real company.
          </div>
          <div style={{display:'flex',gap:8,justifyContent:'center',flexWrap:'wrap',marginBottom:20}}>
            {ROLE_PRESETS.map(p => (
              <button key={p.role} onClick={() => { setForm(f=>({...f,name:p.name,role:p.role,system_prompt:p.prompt})); setView('new') }}
                style={{padding:'6px 14px',borderRadius:7,border:`1px solid ${p.color}40`,background:p.color+'15',color:p.color,cursor:'pointer',fontSize:11,fontFamily:'inherit'}}>
                {p.icon} {p.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div style={{display:'flex',flexDirection:'column',gap:8}}>
          {agents.map(agent => {
            const preset = ROLE_PRESETS.find(p => p.role === agent.role)
            const color  = preset?.color || '#7c8296'
            const pct    = agent.monthly_token_budget
              ? Math.min(100, Math.round(((agent.tokens_this_month||0) / agent.monthly_token_budget) * 100))
              : 0
            return (
              <div key={agent.id} className="card" style={{cursor:'pointer',borderLeft:`3px solid ${color}`}} onClick={() => openProfile(agent)}>
                <div style={{display:'flex',alignItems:'center',gap:12}}>
                  <div style={{width:36,height:36,borderRadius:9,background:color+'20',border:`1px solid ${color}40`,display:'flex',alignItems:'center',justifyContent:'center',fontSize:16,flexShrink:0}}>{preset?.icon||'🤖'}</div>
                  <div style={{flex:1}}>
                    <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:2}}>
                      <span style={{fontSize:13,fontWeight:700}}>{agent.name}</span>
                      <span className="badge" style={{background:color+'20',color,borderColor:color+'30',fontSize:9}}>{agent.role}</span>
                      <span style={{fontSize:9,fontWeight:700,color:statusColor[agent.status]||'var(--t3)'}}>{agent.status}</span>
                    </div>
                    {agent.monthly_token_budget && (
                      <div style={{display:'flex',alignItems:'center',gap:6,marginTop:4}}>
                        <div style={{flex:1,background:'var(--bg3)',borderRadius:99,height:3}}>
                          <div style={{height:3,borderRadius:99,width:pct+'%',background:pct>80?'var(--red)':pct>60?'var(--amb)':'var(--grn)'}}/>
                        </div>
                        <span style={{fontSize:9,color:'var(--t3)',flexShrink:0}}>{pct}% budget</span>
                      </div>
                    )}
                  </div>
                  <span style={{fontSize:11,color:'var(--a2)',flexShrink:0}}>View →</span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
