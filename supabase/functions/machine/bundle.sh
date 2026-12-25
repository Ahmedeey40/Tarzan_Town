#!/bin/bash
# Build the files that are deployed to Supabase as the Edge Function "machine" (same code as here, tests left out).
# Output in dist/: index.ts, lib/db.ts and engine/types.ts (each file turned into plain JavaScript, imports kept)
# and lib/core.ts (the jobs, the live-data loader and the whole engine in one file; it imports ./db.ts).
# Deployed with verify_jwt = false: the function checks the x-machine-secret header itself.
# The Supabase CLI can also deploy the source folder directly: supabase functions deploy machine --no-verify-jwt
set -e
cd "$(dirname "$0")"
ESBUILD="npx --yes esbuild@0.24.0"
rm -rf dist && mkdir -p dist/lib dist/engine
COMMON="--format=esm --target=es2022 --legal-comments=none --minify-whitespace --log-level=error"
$ESBUILD lib/db.ts $COMMON --outfile=dist/lib/db.js
$ESBUILD engine/types.ts $COMMON --outfile=dist/engine/types.js
$ESBUILD index.ts $COMMON --outfile=dist/index.js
printf 'export { ENGINE_VERSION, failJob, nextJob, workOn } from "./jobs.ts";\nexport { dueTimeframes, storeWindow } from "./biquote.ts";\n' > lib/core_entry.ts
trap 'rm -f lib/core_entry.ts' EXIT
$ESBUILD lib/core_entry.ts --bundle --platform=neutral --external:'npm:*' --external:./db.ts $COMMON --outfile=dist/lib/core.js
# Deno reads these as TypeScript files; plain JavaScript is valid there.
for f in dist/index dist/lib/db dist/engine/types dist/lib/core; do mv "$f.js" "$f.ts"; done
sed -i 's#"./lib/biquote.ts"#"./lib/core.ts"#; s#"./lib/jobs.ts"#"./lib/core.ts"#' dist/index.ts
sha256sum dist/index.ts dist/lib/db.ts dist/engine/types.ts dist/lib/core.ts
