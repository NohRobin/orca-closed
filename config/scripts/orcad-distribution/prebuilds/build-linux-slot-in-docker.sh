#!/usr/bin/env bash
# Builds and smokes one Linux glibc server slot into <out-dir>/<slot>, from the committed or edited
# checkout, without touching its node_modules. Usage: build-linux-slot-in-docker.sh <x64|arm64> <out-dir>
set -euo pipefail

arch="${1:?x64 or arm64}"
out_dir="${2:?output directory}"
# Pinned by upstream's server release: glibc 2.28, RHEL 8's own version.
case "$arch" in
  x64) platform=linux/amd64
    image=quay.io/pypa/manylinux_2_28_x86_64@sha256:407f771c51a2c3e83ebe5a7970b4289ead3a6db21d9b9c089168775cad11d328 ;;
  arm64) platform=linux/arm64
    image=quay.io/pypa/manylinux_2_28_aarch64@sha256:c22ffd129ac99a8a42d1f2c2f4e88a9089288dd9ee987a7092da1c7dc48f27a9 ;;
  *) echo "unsupported architecture: $arch" >&2; exit 2 ;;
esac

root="$(cd "$(dirname "$0")/../../../.." && pwd)"
mkdir -p "$out_dir"
out_dir="$(cd "$out_dir" && pwd)"
name="${ORCA_SLOT_CONTAINER_NAME:-orca-server-slot-$arch-$$}"

pin() {
  node --input-type=module -e "
    const pin = await import(process.argv[1])
    const asset = pin.NODE_RUNTIME_ASSETS['linux-$arch-glibc']
    console.log(pin.nodeRuntimeReleaseUrl(asset.source, asset.archive), asset.archiveSha256)
  " "$root/src/shared/node-runtime/node-runtime-pin.ts"
}
read -r node_url node_sha256 <<<"$(pin)"

container="$(docker create --init --platform "$platform" --name "$name" \
  -e ORCA_BACKGROUND_LAUNCH=1 -e CI=1 -e CC=gcc -e CXX=g++ \
  -e PYTHON=/opt/python/cp312-cp312/bin/python3 \
  -e NODE_URL="$node_url" -e NODE_SHA256="$node_sha256" \
  "$image" sleep infinity)"
# By the id this run made: the name may be another build's.
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT
docker start "$container" >/dev/null

(cd "$root" && git ls-files -z --cached --others --exclude-standard |
  while IFS= read -r -d '' file; do [ -e "$file" ] && printf '%s\0' "$file"; done |
  COPYFILE_DISABLE=1 tar --null -T - -cf -) |
  docker exec -i "$container" sh -c 'mkdir -p /work && tar -xf - -C /work'

docker exec -i "$container" bash -s <<'SLOT'
set -euo pipefail
curl -fsSL "$NODE_URL" -o /tmp/node.tar.gz
echo "$NODE_SHA256  /tmp/node.tar.gz" | sha256sum -c -
mkdir -p /opt/node && tar -xzf /tmp/node.tar.gz -C /opt/node --strip-components=1
export PATH="$HOME/.cargo/bin:/opt/node/bin:$PATH"
curl --proto '=https' --tlsv1.2 -fsS https://sh.rustup.rs |
  sh -s -- -y --quiet --profile minimal --default-toolchain stable
cd /work
npm install -g --silent "$(node -p "require('./package.json').packageManager.split('+')[0]")"
pnpm install --frozen-lockfile --ignore-scripts
pnpm build:orcad-prebuilds
slots=config/scripts/orcad-distribution/prebuilds/build-orcad-prebuilds.mjs
node "$slots" --require-slots "$(node "$slots" --print-slot)"
node "$slots" --smoke
SLOT

rm -rf "${out_dir:?}/linux-$arch-glibc-lane"
docker cp "$container:/work/out/orcad-prebuilds" "$out_dir/linux-$arch-glibc-lane"
echo "[build-linux-slot-in-docker] $out_dir/linux-$arch-glibc-lane"
