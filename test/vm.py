#!/usr/bin/env python3
"""Provar hela kedjan i en virtuell dator: USB-installationen med riktiga
tangenttryck, bytet till vårt system, parningen, en uppdatering och en
trasig uppdatering som ska rullas tillbaka.

  test/vm.py ISO IMAGE VERSION BILDMAPP     (IMAGE i registret på localhost:5000)
"""
import json
import os
import pathlib
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

iso, image, version, bilder = sys.argv[1:]
bilder = pathlib.Path(bilder)
bilder.mkdir(parents=True, exist_ok=True)
rot = pathlib.Path(__file__).resolve().parent.parent
arbete = pathlib.Path(tempfile.mkdtemp())
start = time.time()


def logg(*a):
    print(f"[{time.time() - start:5.0f} s]", *a, flush=True)


def vanta(vad, sekunder, prova):
    slut = time.time() + sekunder
    while time.time() < slut:
        svar = prova()
        if svar:
            logg("OK:", vad)
            return svar
        time.sleep(3)
    raise SystemExit(f"FEL: {vad} hände inte på {sekunder} s")


class Dator:
    def __init__(self, namn, *extra):
        self.namn = namn
        self.p = subprocess.Popen([
            "qemu-system-x86_64", "-enable-kvm", "-cpu", "host", "-smp", "4", "-m", "6144",
            "-machine", "q35", "-display", "none", "-vga", "std",
            "-drive", "if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.fd",
            "-drive", f"if=pflash,format=raw,file={arbete}/vars.fd",
            "-drive", f"if=virtio,format=qcow2,file={arbete}/disk.qcow2",
            "-nic", "user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:8080-:80",
            "-serial", f"file:{bilder}/{namn}.log",
            "-serial", f"unix:{arbete}/skal,server=on,wait=off",
            "-monitor", f"unix:{arbete}/mon,server=on,wait=off", *extra])
        self.skal = None

    def monitor(self, rad):
        with socket.socket(socket.AF_UNIX) as s:
            s.connect(f"{arbete}/mon")
            s.settimeout(5)
            s.recv(4096)
            s.sendall(rad.encode() + b"\n")
            time.sleep(0.3)

    def bild(self, namn):
        self.monitor(f"screendump {bilder}/{namn}.ppm")

    def skriv(self, text):
        for t in text:
            self.monitor("sendkey " + ("ret" if t == "\n" else f"shift-{t.lower()}" if t.isupper() else t))

    def kor(self, kommando, tid=60):
        """Kör ett kommando i provets rotskal. None om datorn inte svarar."""
        for _ in range(2):
            try:
                if not self.skal:
                    self.skal = socket.socket(socket.AF_UNIX)
                    self.skal.connect(f"{arbete}/skal")
                m = str(time.time_ns())
                self.skal.settimeout(tid)
                self.skal.sendall(f"stty -echo; {{ {kommando}\n}} 2>&1; echo \"<$?-\"{m}'>'\n".encode())
                ut = b""
                while not (hit := re.search(rb"<(\d+)-" + m.encode() + rb">", ut)):
                    bit = self.skal.recv(65536)
                    if not bit:
                        raise OSError
                    ut += bit
                return ut[:hit.start()].decode(errors="replace")
            except OSError:
                if self.skal:
                    self.skal.close()
                self.skal = None
        return None

    def skarm(self):
        return self.kor("tr -c '[:print:]' ' ' </dev/vcs1", 10) or ""


def info():
    try:
        with urllib.request.urlopen("http://127.0.0.1:8080/api/info", timeout=5) as r:
            return json.load(r)
    except (OSError, ValueError):
        return None


def digest(d):
    ut = d.kor("bootc status --json | jq -r .status.booted.image.imageDigest", 20) or ""
    hit = re.search(r"sha256:[0-9a-f]{64}", ut)
    return hit and hit[0]


def publicera(containerfile):
    subprocess.run(["podman", "build", "-q", "--tls-verify=false", "-t", f"localhost:5000/{image}", "-"],
                   input=f"FROM localhost:5000/{image}-bra\n{containerfile}\n".encode(), check=True)
    subprocess.run(["podman", "push", "-q", "--tls-verify=false", f"localhost:5000/{image}"], check=True)


def main():
    subprocess.run(["cp", "/usr/share/OVMF/OVMF_VARS_4M.fd", f"{arbete}/vars.fd"], check=True)
    subprocess.run(["qemu-img", "create", "-q", "-f", "qcow2", f"{arbete}/disk.qcow2", "40G"], check=True)

    logg("1. Installera från USB")
    d = Dator("installation", "-cdrom", iso, "-no-reboot")
    vanta("frågan om disk", 300, lambda: "Skriv numret" in d.skarm())
    d.bild("1-disk")
    d.skriv("1\n")
    vanta("frågan om lösenord", 30, lambda: "senord: " in d.skarm())
    d.skriv("\n")
    vanta("frågan om radering", 30, lambda: "Skriv RADERA" in d.skarm())
    d.bild("2-radera")
    d.skriv("RADERA\n")
    vanta("installationen klar", 600, lambda: "Klart." in d.skarm())
    d.bild("3-klart")
    d.skriv("\n")
    d.p.wait(120)

    logg("2. Första starten")
    d = Dator("server")
    svar = vanta("servern svarar", 1200, info)
    assert svar["version"] == version, svar
    vanta("hälsokontrollen klar", 120, lambda: "active" in (d.kor("systemctl is-active xhu-halsa") or "").split())
    for enhet in ("xhu-server", "xhu-skarm", "avahi-daemon", "firewalld", "xhu-update.timer"):
        assert "active" in (d.kor(f"systemctl is-active {enhet}") or "").split(), enhet
    logg("misslyckade tjänster:", d.kor("systemctl --failed --no-legend --plain"))
    hittad = d.kor("timeout 15 avahi-browse -rtp _xhu-server._tcp")
    assert "xhu-server.local" in hittad, hittad
    logg("OK: syns i nätverket")
    assert "nouveau" in d.kor("cat /proc/cmdline")
    # Namnet i Avahi och tiden kommer från Ignition.
    assert re.search(r"\bCES?T\b", d.kor("date +%Z"))

    kod = vanta("koden på skärmen", 60, lambda: re.search(r"\b(\d{3}) (\d{3})\b", d.skarm()))
    d.bild("4-servern")
    klient = str(rot / "klient/xhu-server-klient")
    miljo = {**os.environ, "XDG_CONFIG_HOME": str(arbete)}
    subprocess.run([klient, "para", kod[1] + kod[2], "127.0.0.1:8080"], env=miljo, check=True)

    def kort():
        return json.loads(subprocess.run([klient, "kort"], env=miljo, check=True, capture_output=True).stdout)[0]
    k = kort()
    logg(k)
    assert k["rubrik"] == "xhu-server" and k["lage"] != "borta"

    logg("3. En vanlig uppdatering")
    forsta = digest(d)
    publicera("RUN touch /usr/share/xhu-prov")
    d.kor("systemctl start --no-block xhu-update")
    vanta("ny version igång", 600, lambda: digest(d) not in (None, forsta) and info())
    andra = digest(d)
    vanta("hälsokontrollen klar", 120, lambda: andra in (d.kor("cat /var/lib/xhu-update/fungerar") or ""))
    assert kort()["lage"] != "borta", "parningen ska överleva en uppdatering"

    logg("4. En trasig uppdatering")
    publicera("RUN ln -sf false /usr/bin/xhu-server")
    d.kor("systemctl start --no-block xhu-update")
    vanta("trasig version igång", 600, lambda: digest(d) not in (None, andra))
    vanta("tillbaka på förra versionen", 900, lambda: digest(d) == andra and info())
    d.kor("systemctl start xhu-update", 300)
    vanta("trasig version hoppas över", 60,
          lambda: "fungerande version" in (d.kor("cat /var/lib/xhu-update/status.json") or ""))
    assert digest(d) == andra
    assert kort()["lage"] != "borta"
    d.p.terminate()
    logg("Allt fungerar")


try:
    main()
finally:
    for m in ("skal", "mon"):
        (arbete / m).unlink(missing_ok=True)
