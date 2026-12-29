# xhu gaming server: i en SSH-terminal visas en välkomstskärm, och varje kommando syns på serverns
# skärm och i mobilen ("Speldatorn i terminalen: $ podman ps"). Lösenord och nycklar döljs av servern.
if [ -n "${SSH_CONNECTION:-}" ] && [ -n "${PS1:-}" ] && [ -z "${XHU_SSH_HOOK:-}" ]; then
  export XHU_SSH_HOOK=1
  __xhu_peer="${SSH_CONNECTION%% *} $(echo "$SSH_CONNECTION" | cut -d' ' -f2)"
  __xhu_last=""
  __xhu_log() {
    local c
    c=$(HISTTIMEFORMAT= history 1 2>/dev/null | sed -E 's/^ *[0-9]+\*? *//')
    if [ -n "$c" ] && [ "$c" != "$__xhu_last" ]; then
      __xhu_last="$c"
      logger -t xhu-ssh -- "$__xhu_peer|$c" 2>/dev/null
    fi
  }
  PROMPT_COMMAND="__xhu_log${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
  PS1='\[\e[1;38;2;190;255;0m\]xhu\[\e[0m\] \[\e[38;2;140;140;140m\]\w\[\e[0m\] \$ '
  command -v xhu >/dev/null && xhu välkommen
fi
