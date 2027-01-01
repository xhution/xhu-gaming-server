#!/usr/bin/bash
# Startar en osynlig skärm, en egen ljudutgång, ytm-rs och boten.
set -u
export XHU_DATA="${XHU_DATA:-/data}" APP="${APP:-/app}"
RUN="$(mktemp -d /tmp/xhu-ytmbot.XXXXXX)"
export HOME="$XHU_DATA/home" YTM_DATA_DIR="$XHU_DATA/ytm-rs" XDG_RUNTIME_DIR="$RUN" DISPLAY=:77
export LIBGL_ALWAYS_SOFTWARE=1 LANG=C.UTF-8 XHU_SERVER=1 XHU_SINK=xhu XHU_SCREEN_SOCKET="$RUN/screen.sock"
export PULSE_SERVER="unix:$RUN/pulse.sock"
mkdir -p "$HOME" "$YTM_DATA_DIR" "$XHU_DATA/bot" || { echo "Kan inte skriva i $XHU_DATA"; exit 1; }
printf 'pcm.!default pulse\nctl.!default pulse\n' > "$HOME/.asoundrc"

# Fönstret fyller hela skärmen, utan ram eller stängknapp.
mkdir -p "$HOME/.config/openbox"
cat > "$HOME/.config/openbox/rc.xml" <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<openbox_config xmlns="http://openbox.org/3.4/rc">
  <focus><focusNew>yes</focusNew></focus>
  <mouse><context name="Client"><mousebind button="Left" action="Press"><action name="Focus"/><action name="Raise"/></mousebind></context></mouse>
  <applications><application type="normal"><decor>no</decor><maximized>yes</maximized></application></applications>
</openbox_config>
XML

# Slå på styrkanalen i ytm-rs (Stream Deck i inställningarna), utan att röra resten.
ron="$YTM_DATA_DIR/app.ron"
if [ ! -s "$ron" ]; then echo '{"remote_enabled":"1","content_country":"SE"}' > "$ron"
elif grep -q '"remote_enabled"' "$ron"; then sed -i -E 's/("remote_enabled"[[:space:]]*:[[:space:]]*)"[^"]*"/\1"1"/' "$ron"
else sed -i '0,/{/s/{/{"remote_enabled":"1",/' "$ron"; fi

rm -f /tmp/.X77-lock /tmp/.X11-unix/X77
# -nolisten local: appen delar nätverk med servern, och ingen annan ska nå skärmen
Xvfb :77 -screen 0 ${XHU_SCREEN:-760x1000}x24 -nolisten tcp -nolisten local >/dev/null 2>&1 &
pulseaudio -n --daemonize=no --exit-idle-time=-1 --log-level=error \
  -L "module-native-protocol-unix socket=$RUN/pulse.sock auth-anonymous=1" -L "module-null-sink sink_name=xhu rate=48000 channels=2" >/dev/null 2>&1 &
for _ in $(seq 50); do [ -S /tmp/.X11-unix/X77 ] && pactl info >/dev/null 2>&1 && break; sleep 0.2; done
pactl set-default-sink xhu || echo "Ljudutgången startade inte"
openbox >/dev/null 2>&1 &

forever() { while :; do "$@"; sleep 3; done; }
forever x11vnc -quiet -display :77 -forever -shared -nopw -noxdamage -rfbport 0 -unixsock "$XHU_SCREEN_SOCKET" >/dev/null 2>&1 &
forever ytm-rs >/dev/null 2>&1 &

# XHU_DATA pekar ut botens egen mapp, så att koden sparas mellan starterna
XHU_DATA="$XHU_DATA/bot" node "$APP/src/index.js" &
bot=$!
stop() { kill -TERM "$bot" 2>/dev/null; pkill -TERM -x ytm-rs 2>/dev/null; }
trap stop TERM INT
wait "$bot"; code=$?
# ett avbrutet wait kommer tillbaka direkt: vänta in boten på riktigt
wait "$bot" 2>/dev/null
pkill -TERM -x ytm-rs 2>/dev/null; sleep 1
exit "$code"
