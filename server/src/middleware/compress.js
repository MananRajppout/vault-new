// vault-compress — strips filler before every AI call (caveman-claude style)
const FILLER = [
  /\bcan you please\b/gi, /\bcould you please\b/gi, /\bwould you mind\b/gi,
  /\bi was wondering if\b/gi, /\bif you don't mind\b/gi, /\bif possible\b/gi,
  /\bas you know\b/gi, /\bjust to clarify\b/gi, /\bi would like you to\b/gi,
  /\bi want you to\b/gi, /\bplease help me\b/gi, /\bcertainly[,!]?\b/gi,
  /\bof course[,!]?\b/gi, /\babsolutely[,!]?\b/gi, /\bgreat question[,!]?\b/gi,
  /\bthank you for asking\b/gi, /\bin order to\b/gi, /\bthe fact that\b/gi,
  /\bit is worth noting that\b/gi, /\bplease note that\b/gi,
  /\bbasically\b/gi, /\bessentially\b/gi, /\bactually\b/gi, /\bliterally\b/gi,
]
const SHORTEN = [
  ['i would like to', 'i want to'], ['can you help me with', 'help:'],
  ['can you explain', 'explain:'], ['can you show me', 'show:'],
  ['can you write', 'write:'], ['can you create', 'create:'],
  ['can you build', 'build:'], ['can you fix', 'fix:'],
  ['how do i', 'how to'], ['what is the best way to', 'best way to'],
  ['is there a way to', 'how to'], ['i need help with', 'help:'],
  ['i need to', 'need:'],
]

export function compressText(text) {
  if (!text || text.length < 50) return text
  let c = text
  FILLER.forEach(p => { c = c.replace(p, '') })
  SHORTEN.forEach(([long, short]) => {
    c = c.replace(new RegExp(long, 'gi'), short)
  })
  c = c.replace(/  +/g, ' ').trim()
  const saved = Math.round((1 - c.length / text.length) * 100)
  return saved >= 8 ? c : text
}

export function compressMessages(messages) {
  return messages.map(m => ({
    ...m,
    content: typeof m.content === 'string' ? compressText(m.content) : m.content
  }))
}
