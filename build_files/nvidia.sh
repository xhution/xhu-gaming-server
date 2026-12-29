#!/usr/bin/bash
# NVIDIA 580 (sista drivrutinen för Maxwell/Pascal/Volta – t.ex. GTX 980M i MSI GT72).
# Kärnmodulen byggs här, i bygget, så att den bara finns där när systemet startar.
set -euxo pipefail

FEDORA="$(rpm -E %fedora)"
dnf5 install -y \
  "https://mirrors.rpmfusion.org/free/fedora/rpmfusion-free-release-${FEDORA}.noarch.rpm" \
  "https://mirrors.rpmfusion.org/nonfree/fedora/rpmfusion-nonfree-release-${FEDORA}.noarch.rpm"

KVER="$(ls /usr/lib/modules | sort -V | tail -1)"
dnf5 install -y "kernel-devel-${KVER}" akmods

# legacy-paketet om det finns (Fedora 44+), annars huvudpaketet (som på Fedora 43 fortfarande är 580)
if dnf5 info --available akmod-nvidia-580xx >/dev/null 2>&1; then
  dnf5 install -y akmod-nvidia-580xx xorg-x11-drv-nvidia-580xx xorg-x11-drv-nvidia-580xx-cuda
else
  dnf5 install -y akmod-nvidia xorg-x11-drv-nvidia xorg-x11-drv-nvidia-cuda
  rpm -q --qf '%{VERSION}\n' xorg-x11-drv-nvidia | grep -q '^580\.' || { echo "FEL: drivrutinen är inte 580 – GTX 900 stöds inte"; exit 1; }
fi

# bygg kärnmodulen för systemets kärna
mkdir -p /var/cache/akmods /var/log/akmods
chown akmods:akmods /var/cache/akmods /var/log/akmods || true
akmods --force --kernels "${KVER}"
find "/usr/lib/modules/${KVER}" -name 'nvidia*.ko*' | grep -q . || { echo "FEL: NVIDIA-modulen byggdes inte"; cat /var/cache/akmods/nvidia*/*.log 2>/dev/null | tail -50; exit 1; }
depmod -a "${KVER}"

# nouveau ut, nvidia in
cat > /usr/lib/modprobe.d/xhu-nvidia.conf <<'CONF'
blacklist nouveau
options nouveau modeset=0
options nvidia-drm modeset=1 fbdev=1
CONF
mkdir -p /usr/lib/bootc/kargs.d
cat > /usr/lib/bootc/kargs.d/10-xhu-nvidia.toml <<'TOML'
kargs = ["rd.driver.blacklist=nouveau", "modprobe.blacklist=nouveau", "nvidia-drm.modeset=1"]
TOML

# byggverktygen behövs inte i det färdiga systemet
dnf5 remove -y kernel-devel akmods || true
rm -rf /var/cache/akmods /var/log/akmods

# Grafikkortet i appar (xhu AI och mediaservern): NVIDIA Container Toolkit + CDI som skapas vid start
curl -fsSL https://nvidia.github.io/libnvidia-container/stable/rpm/nvidia-container-toolkit.repo -o /etc/yum.repos.d/nvidia-container-toolkit.repo
dnf5 install -y nvidia-container-toolkit || echo "VARNING: nvidia-container-toolkit saknas – apparna kör utan grafikkort"
cat > /usr/lib/systemd/system/xhu-nvidia-cdi.service <<'UNIT'
[Unit]
Description=xhu gaming server – gör grafikkortet tillgängligt för appar (CDI)
After=systemd-modules-load.service
Before=xhu-serverd.service
ConditionPathExists=/usr/bin/nvidia-ctk
StartLimitIntervalSec=600
StartLimitBurst=6

[Service]
Type=oneshot
# drivrutinen kan ta en stund att bli klar efter start – vänta upp till en minut på den
ExecStartPre=/usr/bin/bash -c 'for i in $(seq 1 60); do /usr/bin/nvidia-smi -L >/dev/null 2>&1 && exit 0; sleep 1; done; exit 0'
ExecStart=/usr/bin/nvidia-ctk cdi generate --output=/etc/cdi/nvidia.yaml
RemainAfterExit=yes
Restart=on-failure
RestartSec=30

[Install]
WantedBy=multi-user.target
UNIT
systemctl enable xhu-nvidia-cdi.service || true
