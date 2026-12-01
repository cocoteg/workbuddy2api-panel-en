#!/bin/bash
# SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
# SPDX-License-Identifier: AGPL-3.0-only
# 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel
# Fetch the binary assets omitted from the GitHub snapshot upload
# (the snapshot tool only accepts UTF-8 text files).
# Downloads the 45 binary files from the upstream repository
# (yreidev/workbuddy2api-panel, main branch, AGPL-3.0-only) into place.
# The 4 go:embed-ed clienthello blobs are required to build; the rest are
# test fixtures (clienthello) and docs/favicon images.
# Usage: ./scripts/fetch-binary-assets.sh   (run from the repo root)
set -eu
cd "$(dirname "$0")/.."
BASE="https://raw.githubusercontent.com/yreidev/workbuddy2api-panel/main"
while IFS= read -r f; do
  [ -z "$f" ] && continue
  mkdir -p "$(dirname "$f")"
  echo "fetch $f"
  curl -fsSL -o "$f" "$BASE/$f"
done <<'FILES'
docs/images/hero-dark.webp
docs/images/hero-light.webp
docs/images/mobile-accounts.webp
docs/images/mobile-usage.webp
docs/images/models.webp
docs/images/tasks.webp
docs/images/update.webp
docs/images/usage.webp
internal/upstream/clienthello/qoder-bun142-global.bin
internal/upstream/clienthello/qoder-bun142.bin
internal/upstream/clienthello/qoder-node24.bin
internal/upstream/clienthello/trae-auth-electron39.bin
internal/upstream/clienthello/trae-auth-http2-dynamic.bin
internal/upstream/clienthello/trae-auth-http2-initial-large.bin
internal/upstream/clienthello/trae-auth-http2-initial-megabyte.bin
internal/upstream/clienthello/trae-auth-http2-initial-resize.bin
internal/upstream/clienthello/trae-auth-http2-initial-small.bin
internal/upstream/clienthello/trae-auth-http2-initial-zero.bin
internal/upstream/clienthello/trae-auth-http2-settings.bin
internal/upstream/clienthello/trae-auth-tls12-resume.bin
internal/upstream/clienthello/trae-auth-tls13-resume.bin
internal/upstream/clienthello/trae-code-http2-dynamic.bin
internal/upstream/clienthello/trae-code-http2-initial-large.bin
internal/upstream/clienthello/trae-code-http2-initial-megabyte.bin
internal/upstream/clienthello/trae-code-http2-initial-resize.bin
internal/upstream/clienthello/trae-code-http2-initial-small.bin
internal/upstream/clienthello/trae-code-http2-initial-zero.bin
internal/upstream/clienthello/trae-code-oversized.bin
internal/upstream/clienthello/trae-code-http2.bin
internal/upstream/clienthello/trae-code-tls12-resume.bin
internal/upstream/clienthello/trae-code-tls13-resume.bin
internal/upstream/clienthello/trae-code-ttnet.bin
internal/upstream/clienthello/trae-work-chrome156.bin
internal/upstream/clienthello/trae-work-http2-dynamic.bin
internal/upstream/clienthello/trae-work-http2-initial-large.bin
internal/upstream/clienthello/trae-work-http2-initial-megabyte.bin
internal/upstream/clienthello/trae-work-http2-initial-resize.bin
internal/upstream/clienthello/trae-work-http2-initial-small.bin
internal/upstream/clienthello/trae-work-http2-initial-zero.bin
internal/upstream/clienthello/trae-work-http2-settings.bin
internal/upstream/clienthello/trae-work-tls12-resume.bin
internal/upstream/clienthello/trae-work-tls13-resume.bin
internal/upstream/clienthello/workbuddy-electron37.bin
web/public/apple-touch-icon.png
web/public/favicon-32.png
FILES
echo "done: 45 binary assets restored from upstream"
