#!/usr/bin/env bash
# Ai Office: hidupkan, hentikan dan semak gateway OpenClaw + server dengan satu arahan.
#   bash office.sh start | stop | restart | status | logs | update | autostart on|off
set -u

ROOT="$(cd "$(dirname "$0")" && pwd)"
RUN="$HOME/.aioffice"
mkdir -p "$RUN"
GW_PORT="${GW_PORT:-18789}"
PORT="${PORT:-3000}"
OPENCLAW_BIN="${OPENCLAW_BIN:-openclaw}"
export PORT OPENCLAW_BIN

port_open() {
  node -e "require('net').connect($1,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))" 2>/dev/null
}
wait_port() { # port saat
  for _ in $(seq 1 "$2"); do port_open "$1" && return 0; sleep 1; done
  return 1
}
spawn() { # nama arahan...
  local name="$1"; shift
  if command -v nohup >/dev/null 2>&1; then
    nohup "$@" >>"$RUN/$name.log" 2>&1 &
  else
    "$@" >>"$RUN/$name.log" 2>&1 &
  fi
  echo $! >"$RUN/$name.pid"
}
stop_one() {
  local f="$RUN/$1.pid"
  if [ -f "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null; then
    kill "$(cat "$f")" && echo "  $1 dihentikan"
  else
    echo "  $1 tidak dijalankan oleh skrip ini"
  fi
  rm -f "$f"
}
status() {
  if port_open "$GW_PORT"; then echo "  Gateway : hidup (port $GW_PORT)"; else echo "  Gateway : MATI"; fi
  if port_open "$PORT"; then echo "  Server  : hidup  http://127.0.0.1:$PORT"; else echo "  Server  : MATI"; fi
}

case "${1:-start}" in
  start)
    command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock
    if port_open "$GW_PORT"; then
      echo "Gateway sudah hidup."
    else
      echo "Menghidupkan gateway OpenClaw..."
      spawn gateway "$OPENCLAW_BIN" gateway
      if ! wait_port "$GW_PORT" 90; then
        echo "Gateway tidak hidup dalam 90 saat. Lihat: bash office.sh logs"; exit 1
      fi
    fi
    if port_open "$PORT"; then
      echo "Server sudah hidup."
    else
      echo "Menghidupkan server Ai Office..."
      (cd "$ROOT/server" && spawn server node "$ROOT/server/index.js")
      if ! wait_port "$PORT" 20; then
        echo "Server tidak hidup. Lihat: bash office.sh logs"; exit 1
      fi
    fi
    echo; status
    echo; echo "Buka http://127.0.0.1:$PORT dalam pelayar."
    ;;
  stop)
    stop_one server
    # Server yang dihidupkan di luar skrip ini (pid tiada): hentikan ikut nama proses.
    if port_open "$PORT"; then
      pkill -f "node(\.real)? (index\.js|$ROOT/server/index\.js)$" 2>/dev/null && echo "  server lama dihentikan"
      sleep 2
      port_open "$PORT" && pkill -9 -f "node(\.real)? (index\.js|$ROOT/server/index\.js)$" 2>/dev/null
      for _ in $(seq 1 10); do port_open "$PORT" || break; sleep 1; done
      port_open "$PORT" && echo "  AMARAN: port $PORT masih dipakai. Tutup sesi terminal lain yang menjalankan server."
    fi
    stop_one gateway
    command -v termux-wake-unlock >/dev/null 2>&1 && termux-wake-unlock
    ;;
  restart) bash "$0" stop; sleep 2; bash "$0" start ;;
  autostart)
    # Tambah/buang satu blok dalam ~/.bashrc: setiap kali sesi terminal app OpenClaw dibuka,
    # gateway dan server dihidupkan di belakang (hanya yang mati).
    RC="$HOME/.bashrc"; touch "$RC"
    sed -i '/# >>> ai-office >>>/,/# <<< ai-office <<</d' "$RC"
    case "${2:-on}" in
      on)
        cat >>"$RC" <<EOF
# >>> ai-office >>>
( bash "$ROOT/office.sh" start >>"$RUN/autostart.log" 2>&1 & )
# <<< ai-office <<<
EOF
        echo "Autostart HIDUP. Setiap sesi terminal baru akan hidupkan gateway dan server."
        echo "Buang dengan: bash office.sh autostart off"
        ;;
      off) echo "Autostart DIMATIKAN." ;;
      *) echo "Guna: bash office.sh autostart on|off"; exit 1 ;;
    esac
    ;;
  update)
    # Ambil kod terbaru dari GitHub ke folder ini. server/data/ (pangkalan data) tidak disentuh.
    echo "Memuat turun kod terbaru..."
    curl -fsSL https://github.com/DaqBang/KetickOpis/archive/refs/heads/main.tar.gz | tar xz -C "$ROOT" --strip-components=1 \
      || { echo "Gagal muat turun."; exit 1; }
    # Pasang pakej server (WhatsApp). Kalau gagal, server tetap jalan tanpa WhatsApp.
    if command -v npm >/dev/null 2>&1; then
      echo "Memasang pakej server (kali pertama mungkin ambil beberapa minit)..."
      (cd "$ROOT/server" && npm install --omit=dev --no-audit --no-fund --loglevel=error) \
        || echo "AMARAN: npm install gagal. Ai Office tetap jalan, tapi WhatsApp tidak boleh dihidupkan."
    else
      echo "AMARAN: npm tiada. Ai Office tetap jalan, tapi WhatsApp tidak boleh dihidupkan."
    fi
    echo "Siap. Jalankan: bash office.sh restart"
    ;;
  status) status ;;
  logs)
    for n in gateway server; do
      echo "===== $n ($RUN/$n.log) ====="
      tail -n 25 "$RUN/$n.log" 2>/dev/null || echo "(tiada log)"
    done
    ;;
  *) echo "Guna: bash office.sh start|stop|restart|status|logs|update|autostart"; exit 1 ;;
esac
