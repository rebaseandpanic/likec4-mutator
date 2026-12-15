#!/usr/bin/env bash
# Build a workspace fixture for observing include.fileThreshold in likec4 1.60.0.
set -euo pipefail
W="$1"
rm -rf "$W"
mkdir -p "$W/alpha" "$W/beta" "$W/gamma" "$W/shared/a/b/c" "$W/shared/skip" "$W/edge"

# alpha: threshold 2, shared has 4 files within maxDepth 3 -> warns (4 > 2)
cat > "$W/alpha/likec4.config.json" <<'EOF'
{ "name": "alpha", "include": { "paths": ["../shared", "../missing"], "fileThreshold": 2, "maxDepth": 3 } }
EOF
# beta: same path, threshold 3, exclude skip/** -> project exclude is not applied to the count: 4 > 3, warns
cat > "$W/beta/likec4.config.json" <<'EOF'
{ "name": "beta", "include": { "paths": ["../shared"], "fileThreshold": 3, "maxDepth": 3 }, "exclude": ["**/skip/**"] }
EOF
# gamma: includes shared twice and edge; threshold 1, maxDepth 1
cat > "$W/gamma/likec4.config.json" <<'EOF'
{ "name": "gamma", "include": { "paths": ["../shared", "../shared/", "../edge"], "fileThreshold": 1, "maxDepth": 1 } }
EOF

echo 'specification { element el }' > "$W/alpha/spec.c4"
echo 'model { }' > "$W/beta/m.c4"
echo 'model { }' > "$W/gamma/m.c4"
echo 'model { }' > "$W/shared/one.c4"
echo 'model { }' > "$W/shared/a/two.c4"
echo 'model { }' > "$W/shared/skip/three.c4"
echo 'model { }' > "$W/shared/a/b/c/deep.c4"
echo 'model { }' > "$W/edge/e1.c4"
echo 'model { }' > "$W/edge/e2.likec4"
