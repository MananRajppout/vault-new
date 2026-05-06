'use client'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export default function EmailPage() {
  const [accounts, setAccounts] = useState<any[]>([])
  const [emails, setEmails]     = useState<any[]>([])
  const [active, setActive]     = useState<any>(null)
  const [loading, setLoading]   = useState(true)

  useEffect(() => {
    api('GET','/api/email/accounts').then(r => { if(r.ok) setAccounts(r.data); setLoading(false) })
    api('GET','/api/email/list').then(r => { if(r.ok) setEmails(r.data) })
  }, [])

  return (
    <div style={{display:'flex',height:'calc(100vh - 86px)',overflow:'hidden',margin:-14}}>
      <div style={{width:280,flexShrink:0,borderRight:'1px solid var(--b)',display:'flex',flexDirection:'column',background:'var(--bg2)'}}>
        <div style={{padding:'10px 12px',borderBottom:'1px solid var(--b)',fontSize:12,fontWeight:700}}>📧 Email Hub</div>
        {loading ? <div style={{padding:20,textAlign:'center',color:'var(--t3)',fontSize:11}}>Loading...</div> :
          emails.length === 0 ? (
            <div style={{padding:20,textAlign:'center'}}>
              <div style={{fontSize:32,marginBottom:8}}>📧</div>
              <div style={{fontSize:11,color:'var(--t3)',marginBottom:12}}>No emails yet</div>
              <div style={{fontSize:10,color:'var(--t3)',lineHeight:1.7}}>Connect an email account in Settings to start receiving emails here</div>
            </div>
          ) : emails.map(e => (
            <div key={e.id} onClick={()=>setActive(e)} style={{padding:'8px 12px',borderBottom:'1px solid var(--b)',cursor:'pointer',background:active?.id===e.id?'#4f6ef710':'transparent'}}>
              <div style={{fontSize:11,fontWeight:600,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{e.subject||'(no subject)'}</div>
              <div style={{fontSize:10,color:'var(--t3)'}}>{e.from_address} · {new Date(e.received_at).toLocaleDateString()}</div>
            </div>
          ))
        }
      </div>
      <div style={{flex:1,overflow:'auto',padding:20}}>
        {active ? (
          <>
            <div style={{fontSize:16,fontWeight:700,marginBottom:4}}>{active.subject}</div>
            <div style={{fontSize:11,color:'var(--t3)',marginBottom:16}}>From: {active.from_address} · {new Date(active.received_at).toLocaleString()}</div>
            <div style={{fontSize:13,lineHeight:1.8,color:'var(--t2)',whiteSpace:'pre-wrap'}}>{active.body_text||active.body_html||'(no content)'}</div>
          </>
        ) : (
          <div style={{textAlign:'center',padding:60,color:'var(--t3)'}}>
            <div style={{fontSize:48,marginBottom:12}}>📧</div>
            <div style={{fontSize:14,fontWeight:600}}>Select an email to read</div>
          </div>
        )}
      </div>
    </div>
  )
}
