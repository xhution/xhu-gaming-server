#!/usr/bin/env bash
# Körs inne i systemet när det byggs.
set -euxo pipefail

# Stoppa bygget om drivrutinen inte längre passar GTX 980M (Maxwell). Då
# stannar servern på förra versionen i stället för att tappa grafikkortet.
drivrutin=$(rpm -qa --qf '%{NAME} %{VERSION}\n' | awk '$1 ~ /^nvidia-driver(-cuda)?$/ {print $2; exit}')
[[ $drivrutin == 580.* ]] || { echo "Fel NVIDIA-drivrutin: '$drivrutin'"; rpm -qa | grep -i nvidia; exit 1; }
karna=$(ls /usr/lib/modules)
licens=$(modinfo -k "$karna" -F license nvidia)
[[ $licens == NVIDIA ]] || { echo "Den öppna modulen stöder inte Maxwell: '$licens'"; exit 1; }
# Nätverkskortet i GT72 (Killer E2200).
modinfo -k "$karna" alx >/dev/null

dnf5 -y install avahi avahi-tools
dnf5 clean all

chmod 755 /usr/bin/xhu-server /usr/libexec/xhu-*

# Servern sköter sina egna uppdateringar (xhu-update.timer).
for t in rpm-ostreed-automatic.timer bootc-fetch-apply-updates.timer zincati.service; do
  systemctl mask "$t"
done
# Ett vilande system svarar inte på nätverket.
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target suspend-then-hibernate.target
systemctl mask getty@tty1.service
systemctl enable avahi-daemon.service firewalld.service \
  xhu-server.service xhu-skarm.service xhu-halsa.service xhu-update.timer

firewall-offline-cmd --zone="$(firewall-offline-cmd --get-default-zone)" --add-service=http --add-service=mdns
