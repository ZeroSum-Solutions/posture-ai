#!/bin/bash
# Install dependencies when missing, then start the dev server on port 3000.
set -e
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  npm ci
fi

# Never stop a process this script did not start.
if lsof -ti :3000 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port 3000 is in use. Stop that server yourself, or run: npm run dev -- --port <port>" >&2
  exit 1
fi

# Remove a stale Next.js lock file if its process is gone
if [ -f ".next/dev/lock" ]; then
  LOCK_PID=$(node -e "try{var l=require('./.next/dev/lock');process.stdout.write(String(l.pid))}catch(e){}" 2>/dev/null)
  if [ -n "$LOCK_PID" ]; then
    kill -0 "$LOCK_PID" 2>/dev/null || rm -f .next/dev/lock
  fi
fi

npm run dev
