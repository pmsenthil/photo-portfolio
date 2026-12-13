#!/bin/zsh
set -e
cd "$(dirname "$0")"
export ASTRO_TELEMETRY_DISABLED=1
destination="/_studio/"
if [[ "$1" == "--portfolio" ]]; then destination="/"; fi
origin="http://127.0.0.1:${STUDIO_PORT:-4380}"
if curl --silent --fail "$origin/_studio/library" >/dev/null; then
  open "$origin$destination"
  exit 0
fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
bundled="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin"
if ! command -v node >/dev/null && [[ -x "$bundled/node" ]]; then
  export PATH="$bundled:$PATH"
fi
if ! command -v node >/dev/null || { [[ ! -d node_modules/astro ]] && ! command -v npm >/dev/null; }; then
  echo 'Please install Node.js 24 with npm before opening Studio.'
  read -r '?Press Return to close.'
  exit 1
fi
if [[ ! -d node_modules/astro ]]; then npm ci --no-fund --no-audit; fi
echo 'Opening Portfolio Studio. Keep this window open while editing.'
exec node studio/server.mjs --open "$destination"
