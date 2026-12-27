#!/usr/bin/bash
set -euxo pipefail

# Det servern behöver: hitta varandra i nätverket (mDNS), brandvägg, temperaturer och diskhälsa
dnf5 install -y avahi nss-mdns firewalld lm_sensors smartmontools python3 hostname htop tmux \
  wol ethtool nano rsync openssh-server openssl curl

# den grafiska skärmen: cage (helskärm, inget skrivbord) + cog (en liten webbläsare)
for p in cage firefox mesa-dri-drivers google-noto-sans-fonts; do dnf5 install -y "$p" || echo "VARNING: $p saknas – textskärmen används om skärmen inte kan starta"; done

chmod 0755 /usr/libexec/xhu-serverd /usr/libexec/xhu-console /usr/libexec/xhu-firstboot

# brandväggen: bara det som behövs i hemnätverket
firewall-offline-cmd --add-service=xhu-server --add-service=mdns --add-service=ssh

systemctl enable sshd.service avahi-daemon.service firewalld.service xhu-serverd.service xhu-kiosk.service xhu-firstboot.service
systemctl enable bootc-fetch-apply-updates.timer || true
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target

# namnet i nätverket (kan ändras med: sudo hostnamectl set-hostname ...)
echo xhu-server > /etc/hostname

# xhu-loggan i terminalen när man loggar in
cat > /etc/motd <<'MOTD'

  XHU GAMING SERVER
  Webbsida: http://xhu-server.local:8484
  Uppdatera nu: sudo bootc upgrade   ·   Status: systemctl status xhu-serverd

MOTD
