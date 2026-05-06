// vault-links — detects contradictions between rules/nuggets (Obsidian style)
import { getMany } from '../db/index.js'

// Pairs of concepts that contradict each other
const CONTRADICTION_PAIRS = [
  ['never use', 'always use'], ['don\'t use', 'must use'],
  ['no external', 'use external'], ['zero dependency', 'requires'],
  ['offline', 'requires internet'], ['local only', 'cloud'],
  ['synchronous', 'asynchronous'], ['blocking', 'non-blocking'],
  ['monolith', 'microservice'], ['single file', 'multiple files'],
  ['no database', 'use database'], ['sqlite', 'postgres'],
  ['no authentication', 'authentication required'],
  ['public', 'private'], ['allow all', 'whitelist only'],
]

// Check if two texts likely contradict each other
function likelyContradicts(text1, text2) {
  const t1 = text1.toLowerCase()
  const t2 = text2.toLowerCase()

  // Direct negation check
  for (const [a, b] of CONTRADICTION_PAIRS) {
    if ((t1.includes(a) && t2.includes(b)) ||
        (t1.includes(b) && t2.includes(a))) {
      return { contradicts: true, reason: `"${a}" conflicts with "${b}"` }
    }
  }

  // Shared subject, opposite verbs
  const negations = ['not ', "don't ", "won't ", "never ", "no ", "without "]
  const hasNeg1 = negations.some(n => t1.includes(n))
  const hasNeg2 = negations.some(n => t2.includes(n))

  // If one says something and the other says the opposite about the same topic
  const words1 = new Set(t1.split(/\W+/).filter(w => w.length > 4))
  const words2 = new Set(t2.split(/\W+/).filter(w => w.length > 4))
  const shared  = [...words1].filter(w => words2.has(w))

  if (shared.length >= 3 && hasNeg1 !== hasNeg2) {
    return {
      contradicts: true,
      reason: `Both mention "${shared.slice(0,2).join('", "')}" but with opposite intent`
    }
  }

  return { contradicts: false }
}

export async function checkContradictions(newText, category) {
  try {
    // Get existing nuggets in same or related category
    const existing = await getMany(
      `SELECT id, text, category, importance FROM knowledge_nuggets
       WHERE category=$1 OR importance='high'
       ORDER BY importance DESC, created_at DESC
       LIMIT 100`,
      [category]
    )

    const conflicts = []
    for (const nugget of existing) {
      const result = likelyContradicts(newText, nugget.text)
      if (result.contradicts) {
        conflicts.push({
          nugget_id:    nugget.id,
          nugget_text:  nugget.text.slice(0, 200),
          category:     nugget.category,
          importance:   nugget.importance,
          reason:       result.reason
        })
      }
    }

    return conflicts
  } catch(e) {
    return []
  }
}

export async function checkRuleContradictions(newRuleContent) {
  try {
    const existing = await getMany(
      'SELECT id, title, content FROM ai_rules WHERE active=true ORDER BY priority DESC LIMIT 50',
      []
    )
    const conflicts = []
    for (const rule of existing) {
      const result = likelyContradicts(newRuleContent, rule.content)
      if (result.contradicts) {
        conflicts.push({
          rule_id:    rule.id,
          rule_title: rule.title,
          reason:     result.reason
        })
      }
    }
    return conflicts
  } catch(e) {
    return []
  }
}
