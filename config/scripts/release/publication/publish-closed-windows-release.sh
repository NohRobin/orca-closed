#!/usr/bin/env bash
set -euo pipefail

repo="repos/${GITHUB_REPOSITORY:?}"
tag=${TAG:?}
commit=${GITHUB_SHA:?}

fail() {
  echo "::error::$*" >&2
  exit 1
}

read_release() {
  local pages
  pages=$(gh api --paginate "$repo/releases?per_page=100")
  local matches
  matches=$(jq -cs --arg tag "$tag" '(add // []) | map(select(.tag_name == $tag))' <<< "$pages")
  if jq -e 'any(.[]; .draft == false)' <<< "$matches" >/dev/null; then
    fail "Release $tag is already published. Set a new releaseVersion to publish another build."
  fi
  [[ $(jq 'length' <<< "$matches") -le 1 ]] ||
    fail "More than one draft uses $tag. Leave one draft before retrying."
  release=$(jq -c 'first // null' <<< "$matches")
}

read_tag_commit() {
  local object kind
  object=$(gh api "$repo/git/matching-refs/tags/$tag" |
    jq -c --arg ref "refs/tags/$tag" '.[] | select(.ref == $ref) | .object')
  tag_commit=''
  while [[ -n "$object" ]]; do
    kind=$(jq -er '.type' <<< "$object")
    tag_commit=$(jq -er '.sha' <<< "$object")
    case "$kind" in
      commit) return ;;
      tag) object=$(gh api "$repo/git/tags/$tag_commit" --jq '.object') ;;
      *) fail "Tag $tag points to a $kind instead of a commit." ;;
    esac
  done
}

check_target() {
  read_release
  read_tag_commit
  if [[ -n "$tag_commit" ]]; then
    [[ "$tag_commit" == "$commit" ]] ||
      fail "Tag $tag points to $tag_commit, but the installer was built at $commit."
    [[ "$release" != null ]] ||
      fail "Tag $tag already exists without a draft release. Set a new releaseVersion."
  fi
}

check_target
case "${1:-}" in
  check) exit 0 ;;
  publish) ;;
  *) fail 'Expected check or publish.' ;;
esac

assets=(orca-windows-setup.exe SHA256SUMS.txt)
files=(orca-windows-setup.exe)
if [[ -e dist/orca-windows-setup.exe.blockmap ]]; then
  assets+=(orca-windows-setup.exe.blockmap)
  files+=(orca-windows-setup.exe.blockmap)
fi
(
  cd dist
  test -s orca-windows-setup.exe
  # Written on Windows, where sha256sum marks each name with `*`.
  sha256sum "${files[@]}" | diff - <(sed -E 's/^([0-9a-f]{64}) \*/\1  /' SHA256SUMS.txt)
)

if [[ "$release" == null ]]; then
  gh release create "$tag" --repo "$GITHUB_REPOSITORY" --draft --target "$commit" \
    --title "Orca 폐쇄망 배포판 $tag" \
    --notes "폐쇄망 환경용 Orca Windows x64 NSIS 설치 파일입니다. (기반: Orca ${VERSION%-closed.*}, 커밋 \`$commit\`, 미서명)"
  read_release
fi
release_id=$(jq -er '.id' <<< "$release")

require_same_draft() {
  release=$(gh api "$repo/releases/$release_id")
  jq -e --arg tag "$tag" '.draft == true and .tag_name == $tag' <<< "$release" >/dev/null ||
    fail "Release $tag is no longer the draft selected for publication."
}

# Refresh only the managed installer assets. Keep other attachments on the draft.
for name in orca-windows-setup.exe orca-windows-setup.exe.blockmap SHA256SUMS.txt; do
  require_same_draft
  asset_id=$(jq -r --arg name "$name" '.assets[] | select(.name == $name) | .id' <<< "$release")
  if [[ -n "$asset_id" ]]; then
    gh api --method DELETE "$repo/releases/assets/$asset_id"
  fi
done
require_same_draft
gh release upload "$tag" "${assets[@]/#/dist/}" --repo "$GITHUB_REPOSITORY"

read_tag_commit
if [[ -z "$tag_commit" ]]; then
  require_same_draft
  gh api --method POST "$repo/git/refs" -f "ref=refs/tags/$tag" -f "sha=$commit" >/dev/null
fi
read_tag_commit
[[ "$tag_commit" == "$commit" ]] ||
  fail "Tag $tag points to ${tag_commit:-no commit}, but the installer was built at $commit."

require_same_draft
gh api --method PATCH "$repo/releases/$release_id" -F draft=false --jq '.html_url'
