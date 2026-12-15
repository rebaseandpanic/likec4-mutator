#!/usr/bin/env bash
# Third fixture: a count equal to the threshold, and the default threshold with 31 files.
set -euo pipefail
W="$1"
rm -rf "$W"
mkdir -p "$W/eq" "$W/dflt" "$W/two" "$W/many"

cat > "$W/eq/likec4.config.json" <<'EOF'
{ "name": "equal", "include": { "paths": ["../two"], "fileThreshold": 2 } }
EOF
cat > "$W/dflt/likec4.config.json" <<'EOF'
{ "name": "fallback", "include": { "paths": ["../many"] } }
EOF
echo 'model { }' > "$W/eq/m.c4"
echo 'model { }' > "$W/dflt/m.c4"
echo 'model { }' > "$W/two/a.c4"
echo 'model { }' > "$W/two/b.c4"
for i in $(seq 1 31); do echo 'model { }' > "$W/many/f$i.c4"; done
