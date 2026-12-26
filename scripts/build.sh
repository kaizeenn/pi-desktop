#!/usr/bin/env bash
# Buat .deb dan AppImage. AppImage hanya membawa bagian GStreamer yang dipakai browser bawaan:
# plugin GPU (va, vulkan, nvcodec, ...) sengaja ditinggal, karena bergantung pada driver di komputer pengguna.
set -euo pipefail
cd "$(dirname "$0")/.."
from="/usr/lib/$(uname -m)-linux-gnu/gstreamer-1.0"
picked=$(mktemp -d)
trap 'rm -rf "$picked"' EXIT
missing=()
for name in coreelements app playback typefindfunctions gio audioconvert audioresample audioparsers audiofx volume interleave autodetect \
  pulseaudio alsa videoconvertscale videofilter videoparsersbad videorate deinterlace opengl matroska isomp4 ogg id3demux icydemux wavparse mpegtsdemux \
  subparse subenc opus opusparse vorbis vpx libav mpg123 flac debugutilsbad coretracers; do
  if [ -f "$from/libgst$name.so" ]; then cp "$from/libgst$name.so" "$picked"; else missing+=("$name"); fi
done
if [ ${#missing[@]} -gt 0 ]; then
  echo "Plugin GStreamer belum terpasang: ${missing[*]}" >&2
  echo "Pasang gstreamer1.0-plugins-{base,good,bad}, gstreamer1.0-libav, dan gstreamer1.0-alsa." >&2
  exit 1
fi
GSTREAMER_PLUGINS_DIR="$picked" npx tauri build "$@"
