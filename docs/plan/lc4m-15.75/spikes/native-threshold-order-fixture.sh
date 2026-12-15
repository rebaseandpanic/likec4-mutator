#!/usr/bin/env bash
# Second fixture: project order, a self include ".", and a directory symlink inside an include path.
set -euo pipefail
W="$1"
rm -rf "$W"
mkdir -p "$W/z" "$W/a/b" "$W/lib/real"

cat > "$W/z/likec4.config.json" <<'EOF'
{ "name": "zed", "include": { "paths": ["../lib"], "fileThreshold": 1 } }
EOF
cat > "$W/a/likec4.config.json" <<'EOF'
{ "name": "outer", "include": { "paths": ["../lib", "."], "fileThreshold": 1 } }
EOF
cat > "$W/a/b/likec4.config.json" <<'EOF'
{ "name": "inner", "include": { "paths": ["../../lib"], "fileThreshold": 1 } }
EOF

echo 'model { }' > "$W/z/m.c4"
echo 'model { }' > "$W/a/m1.c4"
echo 'model { }' > "$W/a/m2.c4"
echo 'model { }' > "$W/a/b/m.c4"
echo 'model { }' > "$W/lib/real/one.c4"
echo 'model { }' > "$W/lib/two.c4"
ln -s real "$W/lib/linked"
