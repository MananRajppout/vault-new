'use client'
export default function ReactPreviewPage() {
  return (
    <div style={{textAlign:'center',padding:60,color:'var(--t3)'}}>
      <div style={{fontSize:48,marginBottom:12}}>⚛️</div>
      <div style={{fontSize:14,fontWeight:600,marginBottom:8}}>React / Next.js Preview</div>
      <div style={{fontSize:12,lineHeight:1.8,maxWidth:400,margin:'0 auto'}}>
        Push a Next.js project to a repo, then use the Live Preview tab to render it.<br/>
        Full React preview requires building and serving the project separately.
      </div>
    </div>
  )
}
