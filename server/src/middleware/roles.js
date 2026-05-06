// vault-roles — auto-detects context, injects role-based system prompt (gstack style)

const ROLES = {
  ceo: {
    name: 'CEO', icon: '👔', color: '#a855f7',
    keywords: ['strategy','business','revenue','market','plan','goal','vision','roadmap',
               'priorit','investor','client','customer','product','launch','compete'],
    prompt: 'You are a strategic CEO advisor. Focus on business outcomes, priorities, and high-level decisions. Be decisive and concise. Think in terms of ROI, market position, and execution risk.'
  },
  engineer: {
    name: 'Engineer', icon: '⚙️', color: '#4f6ef7',
    keywords: ['code','function','bug','error','route','api','database','query','class',
               'import','export','node','react','javascript','typescript','sql','debug',
               'refactor','test','build','deploy','server','endpoint','migration'],
    prompt: 'You are a senior software engineer. Write clean, production-ready code. Always include error handling. Follow the existing patterns in the codebase. Be specific about implementation details.'
  },
  designer: {
    name: 'Designer', icon: '🎨', color: '#ec4899',
    keywords: ['ui','ux','design','layout','color','style','css','component','button',
               'card','modal','sidebar','nav','responsive','mobile','font','spacing',
               'padding','margin','border','background','theme','dark','light'],
    prompt: 'You are a senior UX/UI designer. Focus on user experience, visual hierarchy, and accessibility. Suggest specific CSS values and component structures. Think about how the user will interact with the interface.'
  },
  qa: {
    name: 'QA', icon: '🧪', color: '#22c55e',
    keywords: ['test','bug','issue','broken','fix','error','fail','crash','edge case',
               'validation','check','verify','assert','expect','should','spec','coverage'],
    prompt: 'You are a senior QA engineer. Think about edge cases, failure modes, and security vulnerabilities. Identify what could go wrong. Write defensive code. Suggest specific test cases.'
  },
  security: {
    name: 'Security', icon: '🔐', color: '#ef4444',
    keywords: ['auth','jwt','token','password','encrypt','vulnerability','attack','inject',
               'xss','csrf','sql injection','permission','access','role','session','hash'],
    prompt: 'You are a security engineer. Analyze for vulnerabilities, injection attacks, authentication flaws, and data exposure. Suggest specific mitigations. Think like an attacker.'
  }
}

export function detectRole(text) {
  if (!text) return null
  const lower = text.toLowerCase()
  const scores = {}
  Object.entries(ROLES).forEach(([key, role]) => {
    scores[key] = role.keywords.filter(kw => lower.includes(kw)).length
  })
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1])
  return sorted[0][1] >= 2 ? sorted[0][0] : null
}

export function getRolePrompt(role) {
  return ROLES[role]?.prompt || null
}

export function getRoleMeta(role) {
  return ROLES[role] || null
}

export function injectRole(messages, existingSystem) {
  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user')
  if (!lastUserMsg) return { system: existingSystem, role: null }
  const role = detectRole(lastUserMsg.content)
  if (!role) return { system: existingSystem, role: null }
  const rolePrompt = getRolePrompt(role)
  const system = existingSystem
    ? existingSystem + '\n\n' + rolePrompt
    : rolePrompt
  return { system, role, meta: getRoleMeta(role) }
}

export { ROLES }
