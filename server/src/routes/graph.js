// vault-graph — codebase knowledge graph scanner (Graphify-style, from scratch)
import { Router } from 'express'
import { query, getMany, getOne } from '../db/index.js'
import { readFileSync, readdirSync, statSync, existsSync } from 'fs'
import { join, extname, relative } from 'path'
import crypto from 'crypto'

const router = Router()
const STORAGE = process.env.STORAGE_PATH || './storage'

// Language patterns for relationship extraction
const LANG_PATTERNS = {
  '.js':   { imports: [/(?:import|require).*?['"](\..*?)['"]/g], exports: [/export\s+(?:default\s+)?(?:function|class|const|let)\s+(\w+)/g] },
  '.ts':   { imports: [/(?:import|require).*?['"](\..*?)['"]/g], exports: [/export\s+(?:default\s+)?(?:function|class|const|let)\s+(\w+)/g] },
  '.tsx':  { imports: [/(?:import|require).*?['"](\..*?)['"]/g], exports: [/export\s+(?:default\s+)?(?:function|class|const|let)\s+(\w+)/g] },
  '.jsx':  { imports: [/(?:import|require).*?['"](\..*?)['"]/g], exports: [/export\s+(?:default\s+)?(?:function|class|const|let)\s+(\w+)/g] },
  '.py':   { imports: [/(?:from|import)\s+([\w.]+)/g], exports: [/^(?:def|class)\s+(\w+)/gm] },
  '.go':   { imports: [/import\s+[^)]*?"([^"]+)"/g], exports: [/^func\s+(\w+)/gm] },
  '.css':  { imports: [/@import\s+['"]([^'"]+)['"]/g], exports: [] },
  '.html': { imports: [/(?:src|href)=['"]([^'"]+)['"]/g], exports: [] },
}
const TEXT_EXTS = new Set(['.js','.ts','.tsx','.jsx','.py','.go','.css','.html','.json','.md','.sql'])
const SKIP_DIRS = new Set(['node_modules','.git','dist','build','.next','__pycache__','.cache'])

function scanDir(dir, files = [], base = dir) {
  if (!existsSync(dir)) return files
  try {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIRS.has(name)) continue
      const full = join(dir, name)
      const stat = statSync(full)
      if (stat.isDirectory()) scanDir(full, files, base)
      else if (TEXT_EXTS.has(extname(name))) {
        files.push({ path: full, rel: relative(base, full), size: stat.size })
      }
    }
  } catch(e) {}
  return files
}

function extractRelationships(file, content) {
  const ext = extname(file.path)
  const patterns = LANG_PATTERNS[ext]
  if (!patterns) return { imports: [], exports: [], functions: [] }

  const imports = []
  const exports_list = []

  patterns.imports?.forEach(pattern => {
    pattern.lastIndex = 0
    let m
    while ((m = pattern.exec(content)) !== null) {
      if (m[1] && !m[1].startsWith('http')) imports.push(m[1])
    }
  })

  patterns.exports?.forEach(pattern => {
    pattern.lastIndex = 0
    let m
    while ((m = pattern.exec(content)) !== null) {
      if (m[1]) exports_list.push(m[1])
    }
  })

  // Count function/class definitions
  const funcCount = (content.match(/function\s+\w+|=>\s*{|class\s+\w+|def\s+\w+|func\s+\w+/g) || []).length

  return { imports: [...new Set(imports)], exports: exports_list.slice(0, 20), functions: funcCount }
}

// POST /api/graph/scan/:repo — scan a repo and build graph
router.post('/scan/:repo', async (req, res) => {
  try {
    const repo = req.params.repo
    const repoPath = join(STORAGE, 'repos', repo, 'latest')
    if (!existsSync(repoPath)) return res.status(404).json({ error: 'Repo not found or not yet pushed' })

    const files = scanDir(repoPath)
    if (!files.length) return res.status(400).json({ error: 'No scannable files found' })

    res.json({ scanning: true, files: files.length, message: 'Scanning in background — check /api/graph/' + repo + ' in 10 seconds' })

    // Run async
    ;(async () => {
      const nodes = []
      const edges = []

      // Clear old graph
      await query('DELETE FROM graph_nodes WHERE repo=$1', [repo]).catch(()=>{})
      await query('DELETE FROM graph_edges WHERE repo=$1', [repo]).catch(()=>{})

      const fileMap = {}

      for (const file of files) {
        try {
          const content = readFileSync(file.path, 'utf8')
          const hash    = crypto.createHash('sha256').update(content).digest('hex').slice(0, 8)
          const rel     = extractRelationships(file, content)
          const lines   = content.split('\n').length

          const node = {
            repo,
            path:      file.rel,
            name:      file.rel.split('/').pop(),
            ext:       extname(file.path),
            lines,
            functions: rel.functions,
            exports:   JSON.stringify(rel.exports),
            hash,
            connections: 0
          }

          const r = await query(
            `INSERT INTO graph_nodes (repo,path,name,ext,lines,functions,exports,hash)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (repo,path) DO UPDATE SET lines=$5,functions=$6,exports=$7,hash=$8
             RETURNING id`,
            [node.repo,node.path,node.name,node.ext,node.lines,node.functions,node.exports,node.hash]
          )
          node.id = r.rows[0].id
          fileMap[file.rel] = node
          nodes.push(node)
        } catch(e) {}
      }

      // Build edges from imports
      for (const file of files) {
        try {
          const content = readFileSync(file.path, 'utf8')
          const rel     = extractRelationships(file, content)
          const srcNode = fileMap[file.rel]
          if (!srcNode?.id) continue

          for (const imp of rel.imports) {
            // Resolve relative import to actual file path
            const dir = file.rel.split('/').slice(0,-1).join('/')
            let resolved = imp.replace(/^\.\//, dir ? dir + '/' : '')
              .replace(/^\.\.\//, dir.split('/').slice(0,-1).join('/') + '/')

            // Try with extensions
            let targetNode = fileMap[resolved]
            if (!targetNode) {
              for (const ext of ['.js','.ts','.tsx','.jsx','/index.js','/index.ts']) {
                targetNode = fileMap[resolved + ext]
                if (targetNode) break
              }
            }

            if (targetNode?.id) {
              await query(
                `INSERT INTO graph_edges (repo,source_id,target_id,type)
                 VALUES ($1,$2,$3,'import') ON CONFLICT DO NOTHING`,
                [repo, srcNode.id, targetNode.id]
              ).catch(()=>{})
              edges.push({ source: srcNode.path, target: targetNode.path })
            }
          }
        } catch(e) {}
      }

      // Update connection counts
      await query(
        `UPDATE graph_nodes gn SET connections = (
           SELECT COUNT(*) FROM graph_edges ge
           WHERE ge.source_id=gn.id OR ge.target_id=gn.id
         ) WHERE repo=$1`,
        [repo]
      ).catch(()=>{})

      // Save scan metadata
      await query(
        `INSERT INTO graph_scans (repo, node_count, edge_count, scanned_at)
         VALUES ($1,$2,$3,NOW())
         ON CONFLICT (repo) DO UPDATE SET node_count=$2, edge_count=$3, scanned_at=NOW()`,
        [repo, nodes.length, edges.length]
      ).catch(()=>{})
    })()
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/graph/:repo — get graph data
router.get('/:repo', async (req, res) => {
  try {
    const scan = await getOne('SELECT * FROM graph_scans WHERE repo=$1', [req.params.repo]).catch(()=>null)
    if (!scan) return res.json({ scanned: false })

    const nodes = await getMany('SELECT * FROM graph_nodes WHERE repo=$1 ORDER BY connections DESC', [req.params.repo])
    const edges = await getMany(
      `SELECT ge.*, src.path as source_path, tgt.path as target_path
       FROM graph_edges ge
       JOIN graph_nodes src ON src.id=ge.source_id
       JOIN graph_nodes tgt ON tgt.id=ge.target_id
       WHERE ge.repo=$1`,
      [req.params.repo]
    )
    const godNodes = nodes.filter(n => n.connections >= 5).slice(0, 10)

    res.json({ scanned: true, scan, nodes, edges, godNodes })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

// GET /api/graph/:repo/report — generate CLAUDE.md
router.get('/:repo/report', async (req, res) => {
  try {
    const data = await (async () => {
      const scan = await getOne('SELECT * FROM graph_scans WHERE repo=$1', [req.params.repo]).catch(()=>null)
      if (!scan) return null
      const nodes    = await getMany('SELECT * FROM graph_nodes WHERE repo=$1 ORDER BY connections DESC LIMIT 20', [req.params.repo])
      const edges    = await getMany('SELECT COUNT(*)::int as count FROM graph_edges WHERE repo=$1', [req.params.repo])
      const godNodes = nodes.filter(n => n.connections >= 5)
      return { scan, nodes, edges: edges[0]?.count || 0, godNodes }
    })()

    if (!data) return res.json({ error: 'No graph found. Run /scan first.' })

    const report = `# ${req.params.repo} — CLAUDE.md (Auto-generated by POM Vault Graph)

## Repository Overview
- **Files**: ${data.scan.node_count}
- **Connections**: ${data.scan.edge_count}
- **Scanned**: ${new Date(data.scan.scanned_at).toLocaleDateString()}

## God Nodes (Most Connected Files)
${data.godNodes.map(n => `- \`${n.path}\` — ${n.connections} connections, ${n.lines} lines, ${n.functions} functions`).join('\n') || 'None found'}

## Architecture Notes
These files are the most critical. Changes here affect the most other files.
Before modifying any god node, check what imports it with: GET /api/graph/${req.params.repo}

## File Structure Summary
${data.nodes.slice(0, 15).map(n => `- \`${n.path}\` (${n.lines} lines)`).join('\n')}

## How to Query This Graph
- GET /api/graph/${req.params.repo} — full graph JSON
- POST /api/graph/scan/${req.params.repo} — re-scan after changes
`
    res.json({ report, ...data })
  } catch(err) { res.status(500).json({ error: err.message }) }
})

export default router
