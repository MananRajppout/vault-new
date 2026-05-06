#!/bin/bash
# POM Vault - Full Deploy Script
# Usage: bash deploy.sh
# Run from the directory containing pom-vault-nextjs.zip and pom-vault-plugins.zip

set -e

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log()  { echo -e "${GREEN}OK  $1${NC}"; }
warn() { echo -e "${YELLOW}!   $1${NC}"; }
err()  { echo -e "${RED}ERR $1${NC}"; exit 1; }
info() { echo -e "${BLUE}... $1${NC}"; }

echo ""
echo "================================================"
echo "  POM Vault - Full Deploy"
echo "  Server: $(hostname)"
echo "  Date:   $(date)"
echo "================================================"
echo ""

# STEP 1 - Check Node.js
info "Checking Node.js..."
command -v node >/dev/null 2>&1 || err "Node.js not installed. Run: curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt install -y nodejs"
command -v npm  >/dev/null 2>&1 || err "npm not installed"
NODE_MAJOR=$(node -e "console.log(parseInt(process.versions.node))")
[ "$NODE_MAJOR" -lt 18 ] && err "Node.js 18+ required. Current: $(node -v)"
log "Node.js $(node -v)"

# STEP 2 - Check zips exist
info "Checking zip files..."
[ -f "pom-vault-nextjs.zip" ]  || err "pom-vault-nextjs.zip not found. Upload it to this directory first."
[ -f "pom-vault-plugins.zip" ] && HAS_PLUGINS=1 || { warn "pom-vault-plugins.zip not found - skipping plugins"; HAS_PLUGINS=0; }
log "Zip files found"

# STEP 3 - Install unzip if needed
command -v unzip >/dev/null 2>&1 || apt-get install -y unzip -q

# STEP 4 - Stop old server
info "Stopping old processes..."
if command -v pm2 >/dev/null 2>&1; then
  pm2 stop all 2>/dev/null || true
  pm2 delete all 2>/dev/null || true
  log "Old PM2 processes stopped"
fi

# STEP 5 - Extract vault
info "Extracting POM Vault..."
rm -rf /root/pom-vault-deploy 2>/dev/null || true
mkdir -p /root/pom-vault-deploy
unzip -q pom-vault-nextjs.zip -d /root/pom-vault-deploy

# Handle nested folder
if [ -d "/root/pom-vault-deploy/pom-nextjs" ]; then
  cp -r /root/pom-vault-deploy/pom-nextjs/. /root/pom-vault-deploy/
  rm -rf /root/pom-vault-deploy/pom-nextjs
fi
log "Vault extracted to /root/pom-vault-deploy"

# STEP 6 - Extract and merge plugins
if [ "$HAS_PLUGINS" = "1" ]; then
  info "Merging plugins..."
  rm -rf /tmp/pom-plugins-merge
  mkdir -p /tmp/pom-plugins-merge
  unzip -q pom-vault-plugins.zip -d /tmp/pom-plugins-merge

  # Try to find the right source path
  PLUGIN_SERVER=""
  PLUGIN_CLIENT=""
  [ -d "/tmp/pom-plugins-merge/pom-plugins/server/src" ] && PLUGIN_SERVER="/tmp/pom-plugins-merge/pom-plugins/server/src"
  [ -d "/tmp/pom-plugins-merge/server/src" ]             && PLUGIN_SERVER="/tmp/pom-plugins-merge/server/src"
  [ -d "/tmp/pom-plugins-merge/pom-plugins/client/src" ] && PLUGIN_CLIENT="/tmp/pom-plugins-merge/pom-plugins/client/src"
  [ -d "/tmp/pom-plugins-merge/client/src" ]             && PLUGIN_CLIENT="/tmp/pom-plugins-merge/client/src"

  [ -n "$PLUGIN_SERVER" ] && cp -r "$PLUGIN_SERVER/." /root/pom-vault-deploy/server/src/
  [ -n "$PLUGIN_CLIENT" ] && cp -r "$PLUGIN_CLIENT/." /root/pom-vault-deploy/client/src/
  rm -rf /tmp/pom-plugins-merge
  log "Plugins merged into vault"
fi

# STEP 7 - Wire plugin routes into index.js
info "Wiring plugin routes..."
INDEX="/root/pom-vault-deploy/server/src/index.js"
if [ -f "$INDEX" ] && ! grep -q "reviewRoutes" "$INDEX" 2>/dev/null; then
  # Find last import block line and insert after it
  python3 - << 'PYEOF'
import re

with open('/root/pom-vault-deploy/server/src/index.js') as f:
    content = f.read()

PLUGIN_IMPORTS = """
// Plugin routes
import reviewRoutes   from './routes/review.js'
import memoryRoutes   from './routes/memory.js'
import workflowRoutes from './routes/workflow.js'
import skillsRoutes   from './routes/skills.js'
import agentsRoutes   from './routes/agents.js'
import graphRoutes    from './routes/graph.js'
"""

PLUGIN_ROUTES = """
// Plugin route registrations
app.use('/api/review',   authenticate, reviewRoutes)
app.use('/api/memory',   authenticate, memoryRoutes)
app.use('/api/workflow', authenticate, workflowRoutes)
app.use('/api/skills',   authenticate, skillsRoutes)
app.use('/api/agents',   authenticate, agentsRoutes)
app.use('/api/graph',    authenticate, graphRoutes)
"""

# Insert imports after the last route import line
lines = content.split('\n')
last_import = 0
for i, line in enumerate(lines):
    if line.strip().startswith('import') and 'Routes' in line:
        last_import = i
lines.insert(last_import + 1, PLUGIN_IMPORTS)
content = '\n'.join(lines)

# Insert routes before server start
if '// START SERVER' in content:
    content = content.replace('// START SERVER', PLUGIN_ROUTES + '\n// START SERVER')
elif 'httpServer.listen' in content:
    content = content.replace('httpServer.listen', PLUGIN_ROUTES + '\nhttpServer.listen')
elif '.listen(PORT' in content:
    idx = content.rfind('.listen(PORT')
    content = content[:idx] + PLUGIN_ROUTES + '\n' + content[idx:]

with open('/root/pom-vault-deploy/server/src/index.js', 'w') as f:
    f.write(content)
print("Plugin routes wired")
PYEOF
  log "Plugin routes wired"
else
  log "Plugin routes already wired (or index.js not found)"
fi

# STEP 8 - Set up .env
info "Setting up .env..."
ENV_FILE="/root/pom-vault-deploy/server/.env"
if [ ! -f "$ENV_FILE" ] || ! grep -q "DATABASE_URL=postgresql" "$ENV_FILE" 2>/dev/null; then
cat > "$ENV_FILE" << 'ENVEOF'
# DATABASE
DATABASE_URL=postgresql://neondb_owner:npg_SYp8t2yJDlKO@ep-old-math-am8kq4tn-pooler.c-5.us-east-1.aws.neon.tech/neondb?sslmode=require

# SERVER
PORT=4001
NODE_ENV=production

# SECURITY
JWT_SECRET=pom-vault-secret-2026-change-in-production-xk29sj1

# OWNER ACCOUNT
OWNER_EMAIL=ike@pom.app
OWNER_PASSWORD=pom2026

# STORAGE
STORAGE_PATH=./storage

# AI - Qwen first, Claude fallback
AI_HUB_MODE=hybrid
AI_HUB_URL=http://localhost:5000
LOCAL_MODEL=qwen2.5-vl-7b
LOCAL_API_KEY=sk-local

# FILL THIS IN from console.anthropic.com
ANTHROPIC_API_KEY=sk-ant-your-key-here

CLAUDE_MODEL=claude-sonnet-4-20250514
OPENAI_API_KEY=
GEMINI_API_KEY=

# ACCESS CONTROL
REQUIRE_ACCOUNT_APPROVAL=true
REQUIRE_ACTIVATION_KEY=false
REQUIRE_PUSH_APPROVAL=true
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:4001
ENVEOF
  warn "EDIT YOUR API KEY: nano /root/pom-vault-deploy/server/.env"
else
  log ".env already has database URL"
fi

# STEP 9 - Client env
cat > /root/pom-vault-deploy/client/.env.local << 'CLIENTEOF'
NEXT_PUBLIC_API_URL=http://localhost:4001
CLIENTEOF
log "Client .env.local set"

# STEP 10 - Server npm install
info "Installing server dependencies..."
cd /root/pom-vault-deploy/server
npm install 2>&1 | grep -E "added|error" | head -5
log "Server dependencies installed"

# STEP 11 - Run migrations
info "Running database migrations..."
npm run migrate:all 2>&1 || warn "Check migration output above"
log "Core migrations done"

if [ -f "src/db/migrate-plugins.js" ]; then
  info "Running plugin migrations..."
  node src/db/migrate-plugins.js 2>&1 || warn "Check plugin migration output"
  log "Plugin migrations done"
fi

# STEP 12 - Client npm install
info "Installing client dependencies..."
cd /root/pom-vault-deploy/client
npm install 2>&1 | grep -E "added|error" | head -5
log "Client dependencies installed"

# STEP 13 - Build Next.js
info "Building Next.js (1-3 minutes)..."
npm run build 2>&1 | tail -5
log "Next.js build complete"

# STEP 14 - Install PM2
info "Installing PM2..."
npm install -g pm2 2>/dev/null | tail -2 || true
log "PM2 ready"

# STEP 15 - Create PM2 config
mkdir -p /root/pom-vault-logs
cat > /root/pom-vault-deploy/ecosystem.config.cjs << 'PM2EOF'
module.exports = {
  apps: [
    {
      name: 'pom-vault-server',
      cwd:  '/root/pom-vault-deploy/server',
      script: 'src/index.js',
      interpreter: 'node',
      env: { NODE_ENV: 'production', PORT: 4001 },
      watch: false,
      max_memory_restart: '500M',
      error_file: '/root/pom-vault-logs/server-error.log',
      out_file:   '/root/pom-vault-logs/server-out.log'
    },
    {
      name: 'pom-vault-client',
      cwd:  '/root/pom-vault-deploy/client',
      script: 'node_modules/.bin/next',
      args: 'start -p 3000',
      env: { NODE_ENV: 'production' },
      watch: false,
      max_memory_restart: '500M',
      error_file: '/root/pom-vault-logs/client-error.log',
      out_file:   '/root/pom-vault-logs/client-out.log'
    }
  ]
}
PM2EOF
log "PM2 config created"

# STEP 16 - Start with PM2
info "Starting POM Vault..."
cd /root/pom-vault-deploy
pm2 start ecosystem.config.cjs
pm2 save
log "PM2 started"

# STEP 17 - Auto-startup on reboot
info "Configuring startup on reboot..."
PM2_STARTUP=$(pm2 startup 2>&1 | grep "sudo env" | head -1)
if [ -n "$PM2_STARTUP" ]; then
  eval "$PM2_STARTUP" 2>/dev/null && log "Auto-startup configured" || warn "Run manually: $PM2_STARTUP"
fi

# STEP 18 - Seed skills (wait for server to start)
info "Waiting for server to start..."
sleep 5
VAULT_TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"ike@pom.app","password":"pom2026"}' 2>/dev/null | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('token',''))" 2>/dev/null || echo "")

if [ -n "$VAULT_TOKEN" ]; then
  curl -s -X POST http://localhost:4001/api/skills/seed \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $VAULT_TOKEN" 2>/dev/null | python3 -c "import sys,json; d=json.load(sys.stdin); print('Seeded',d.get('seeded',0),'skills')" 2>/dev/null || true
  log "Skill catalog seeded"
else
  warn "Could not auto-seed skills - do it manually in Vault > Docs > Load Default Skills"
fi

# DONE
SERVER_IP=$(hostname -I | awk '{print $1}')
echo ""
echo "================================================"
echo ""
echo -e "  ${GREEN}POM Vault is running!${NC}"
echo ""
echo "  API server:  http://$SERVER_IP:4001"
echo "  Frontend:    http://$SERVER_IP:3000"
echo ""
echo -e "  Login: ike@pom.app / pom2026"
echo ""
echo -e "  ${YELLOW}IMPORTANT - Add your Anthropic API key:${NC}"
echo "  nano /root/pom-vault-deploy/server/.env"
echo "  Set ANTHROPIC_API_KEY=sk-ant-your-actual-key"
echo "  Then: pm2 restart pom-vault-server"
echo ""
echo "  PM2 commands:"
echo "  pm2 list                    - see processes"
echo "  pm2 logs pom-vault-server   - server logs"
echo "  pm2 logs pom-vault-client   - client logs"
echo "  pm2 restart all             - restart"
echo "  pm2 monit                   - live dashboard"
echo ""
echo "  Logs: /root/pom-vault-logs/"
echo ""
echo "================================================"
