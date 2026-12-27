#!/usr/bin/env bash
# Bygger USB-filen: installation/bygg-iso.sh IMAGE UTFIL [EXTRA_IGNITION]
# EXTRA_IGNITION används bara av provet i test/vm.py.
set -euo pipefail
image=$1 ut=$(realpath -m "$2") extra=${3:+$(realpath "$3")}
har=$(dirname "$(realpath "$0")")
arbete=$(mktemp -d)
trap 'rm -rf "$arbete"' EXIT

butane() { podman run --rm -i -v "$arbete:/w:Z" -w /w quay.io/coreos/butane:release --strict --files-dir /w "$@"; }
installer() { podman run --rm -v "$arbete:/w:Z" -w /w quay.io/coreos/coreos-installer:release "$@"; }

cp "$har/xhu-installera" "$arbete/"
sed "s|@IMAGE@|$image|" "$har/server.bu" | butane >"$arbete/server.ign"
if [[ $extra ]]; then
  jq -s '.[0].storage.files += .[1].storage.files | .[0].systemd.units += .[1].systemd.units | .[0]' "$arbete/server.ign" "$extra" >"$arbete/ny"
  mv "$arbete/ny" "$arbete/server.ign"
fi
sed "s|@IMAGE@|$image|" "$har/usb.bu" | butane >"$arbete/usb.ign"
val=(--live-ignition usb.ign)
if [[ $extra ]]; then
  cp "$extra" "$arbete/extra.ign"
  val+=(--live-ignition extra.ign)
fi

installer download -s stable -p metal -f iso
installer iso customize "${val[@]}" -o xhu.iso "$(cd "$arbete" && ls fedora-coreos-*.iso)"
mkdir -p "$(dirname "$ut")"
mv "$arbete/xhu.iso" "$ut"
