#!/usr/bin/bash
set -euxo pipefail

# Det servern behöver: hitta varandra i nätverket (mDNS), brandvägg, temperaturer och diskhälsa
dnf5 install -y avahi nss-mdns firewalld lm_sensors smartmontools python3 hostname htop tmux \
  wol ethtool nano rsync e2fsprogs openssh-server openssl curl \
  ntfs-3g exfatprogs dosfstools qrencode glibc-langpack-sv

# Trådlöst nätverk: NetworkManager med wifi och firmware för vanliga wifi-kort
# (MSI GT72 har ett Killer/Qualcomm Atheros-kort som behöver ath10k-firmware)
dnf5 install -y NetworkManager NetworkManager-wifi wpa_supplicant iw iputils
for p in atheros-firmware iwlwifi-mvm-firmware iwlwifi-dvm-firmware realtek-firmware brcmfmac-firmware mt7xxx-firmware; do
  dnf5 install -y "$p" || echo "VARNING: $p saknas"
done

# SSH-nycklarna som xhu-serverd skriver ligger i /var/lib/xhu-sftp och /var/lib/xhu-ssh.
# SELinux måste märka dem som SSH-nycklar, annars nekar sshd dem (Permission denied (publickey)).
dnf5 install -y policycoreutils-python-utils || true
semanage fcontext -a -t ssh_home_t '/var/lib/xhu-sftp(/.*)?' 2>/dev/null || semanage fcontext -m -t ssh_home_t '/var/lib/xhu-sftp(/.*)?' || true
semanage fcontext -a -t ssh_home_t '/var/lib/xhu-ssh(/.*)?' 2>/dev/null || semanage fcontext -m -t ssh_home_t '/var/lib/xhu-ssh(/.*)?' || true

# SFTP (sshd_session_t) får läsa och skriva USB-diskar och Delat lager
semodule -i /usr/share/xhu-server/selinux/xhu_sftp.cil || echo "VARNING: SELinux-modulen för SFTP gick inte att installera"

# Windows-delning (SMB): Samba + wsdd så att servern syns under Nätverk i Utforskaren. Av tills den slås på i appen.
dnf5 install -y samba samba-common-tools wsdd || dnf5 install -y samba samba-common-tools
systemctl disable smb.service nmb.service wsdd.service 2>/dev/null || true

# delat lager: mergerfs (slår ihop diskar utan formatering) och SnapRAID (valfritt nattligt skydd)
dnf5 install -y fuse3 snapraid || dnf5 install -y fuse3
# GitHubs API svarar ibland tomt (gräns för anrop) – försök några gånger och fall tillbaka på en känd version
MURL=""
for i in 1 2 3; do
  MURL=$(curl -fsSL https://api.github.com/repos/trapexit/mergerfs/releases/latest 2>/dev/null | python3 -c '
import json, re, sys
try:
    a = [x["browser_download_url"] for x in json.load(sys.stdin)["assets"]]
except Exception:
    a = []
rpm = sorted([u for u in a if re.search(r"\.fc(\d+)\.x86_64\.rpm$", u) and int(re.search(r"\.fc(\d+)\.", u).group(1)) <= int(sys.argv[1])],
             key=lambda u: int(re.search(r"\.fc(\d+)\.", u).group(1)))
print(rpm[-1] if rpm else "")' "$(rpm -E %fedora)") || MURL=""
  [ -n "$MURL" ] && break
  sleep 10
done
[ -n "$MURL" ] || MURL=https://github.com/trapexit/mergerfs/releases/download/2.42.0/mergerfs-2.42.0-1.fc43.x86_64.rpm
dnf5 install -y "$MURL"
command -v mergerfs
command -v snapraid || echo "VARNING: snapraid saknas – skyddet går inte att slå på"

# fjärråtkomst över internet: Tailscale (krypterat, ingen port behöver öppnas i routern)
curl -fsSL https://pkgs.tailscale.com/stable/fedora/tailscale.repo -o /etc/yum.repos.d/tailscale.repo
dnf5 install -y tailscale
systemctl enable tailscaled.service

# Cloudflare Tunnel (cloudflared) – egen adress som joachimkantola.se utan att öppna routern
for i in 1 2 3 4 5; do
  curl -fsSL --retry 3 -o /tmp/cloudflared.rpm \
    https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-x86_64.rpm && break
  sleep $((i * 10))
done
dnf5 install -y /tmp/cloudflared.rpm
rm -f /tmp/cloudflared.rpm

# den grafiska skärmen: cage (helskärm, inget skrivbord) + cog (en liten webbläsare)
for p in cage firefox mesa-dri-drivers google-noto-sans-fonts; do dnf5 install -y "$p" || echo "VARNING: $p saknas – textskärmen används om skärmen inte kan starta"; done

chmod 0755 /usr/libexec/xhu-serverd /usr/libexec/xhu-console /usr/libexec/xhu-firstboot /usr/bin/xhu

# brandväggen: bara det som behövs i hemnätverket
firewall-offline-cmd --add-service=xhu-server --add-service=mdns --add-service=ssh

systemctl enable sshd.service avahi-daemon.service firewalld.service xhu-serverd.service xhu-kiosk.service xhu-firstboot.service xhu-hostname.service
systemctl enable bootc-fetch-apply-updates.timer || true
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target

# uppstartsskärm i xhu-stil (XHU GAMING SERVER) – initramfs byggs om med temat
dnf5 install -y plymouth plymouth-plugin-script
plymouth-set-default-theme xhu
KVER="$(ls /usr/lib/modules | sort -V | tail -1)"
DRACUT_NO_XATTR=1 dracut --force --no-hostonly --reproducible --add ostree --add plymouth \
  --kver "$KVER" "/usr/lib/modules/$KVER/initramfs.img"
mkdir -p /usr/lib/bootc/kargs.d
cat > /usr/lib/bootc/kargs.d/05-xhu-splash.toml <<'TOML'
kargs = ["rhgb", "quiet", "splash"]
TOML

# svensk tid (kan ändras med: sudo timedatectl set-timezone ...)
ln -sf ../usr/share/zoneinfo/Europe/Stockholm /etc/localtime

# namnet i nätverket (kan ändras med: sudo hostnamectl set-hostname ...)
echo xhu-server > /etc/hostname

# xhu-loggan i terminalen när man loggar in
cat > /etc/motd <<'MOTD'

  XHU GAMING SERVER
  Webbsida: http://xhu-server.local:8484
  Uppdatera nu: sudo bootc upgrade   ·   Status: systemctl status xhu-serverd

MOTD
