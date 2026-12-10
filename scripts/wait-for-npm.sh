set -euo pipefail
version=$1
expected=$(jq -er .integrity dist/npm-pack.json)
deadline=$((SECONDS + 1200))
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
while (( SECONDS < deadline )); do
  if npm view "@solidrpc/agent@$version" dist --prefer-online --fetch-retries=0 --fetch-timeout=15000 --json > "$tmp/dist.json"; then
    actual=$(jq -er .integrity "$tmp/dist.json")
    if [[ "$actual" != "$expected" ]]; then
      echo "::error::Published npm integrity differs from the approved archive"
      exit 1
    fi
    if jq -e '.attestations.provenance.predicateType | contains("slsa")' "$tmp/dist.json" >/dev/null &&
       [[ "$(npm view @solidrpc/agent version --prefer-online --fetch-retries=0 --fetch-timeout=15000)" == "$version" ]] &&
       curl -fsSL --max-time 30 --proto '=https' "$(jq -er .tarball "$tmp/dist.json")" -o "$tmp/package.tgz"; then
      cmp "$tmp/package.tgz" "dist/solidrpc-agent-$version.tgz"
      jq .integrity "$tmp/dist.json" > dist/registry-integrity.json
      exit 0
    fi
  fi
  echo "Waiting for npm metadata, provenance, latest tag and download for $version"
  sleep 15
done
echo "::error::npm visibility timed out. Check the existing publication before any retry."
exit 1
