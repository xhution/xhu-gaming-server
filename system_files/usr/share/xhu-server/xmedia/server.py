#!/usr/bin/env python3
"""XHU Media Server 3 – DLNA-mediaserver, webbspelare och livesändning.

Bygger på Joachims XHU Media Server v2. Körs som app på xhu gaming server
(i en container med Network=host) men fungerar på vilken Linux som helst.

Inställningar via miljövariabler:
  XMS_NAME     namnet som TV:n visar             (XHU Media Server)
  XMS_PORT     webbport                          (8090)
  XMS_LIBS     bibliotek "Namn=/sökväg;Namn=/sökväg"
  XMS_KEY      nyckel för livesändning (tom = livesändning av)
  XMS_LIVE     mapp för livesegment              (/tmp/xms-live)
  XMS_STATIC   webbsidans filer                  (mappen static/ bredvid)
  XMS_XHUWEB   xhu-loggan och typsnitten         (/usr/share/xhu-server/web)

Endast Python-standardbiblioteket.
"""
import hashlib
import hmac
import shutil
import subprocess
import html
import json
import mimetypes
import os
import re
import socket
import struct
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

VERSION = "3.2.1"
HERE = Path(__file__).resolve().parent
NAME = os.environ.get("XMS_NAME", "").strip() or "XHU Media Server"
PORT = int(os.environ.get("XMS_PORT", "8090") or 8090)
KEY = os.environ.get("XMS_KEY", "").strip()
LIVE = Path(os.environ.get("XMS_LIVE", "/tmp/xms-live"))
STATIC = Path(os.environ.get("XMS_STATIC", str(HERE / "static")))
XHUWEB = Path(os.environ.get("XMS_XHUWEB", "/usr/share/xhu-server/web"))
LIVE.mkdir(parents=True, exist_ok=True)

VIDEO = {".mp4", ".mkv", ".avi", ".mov", ".wmv", ".m4v", ".ts", ".m2ts", ".webm", ".mpg", ".mpeg"}
AUDIO = {".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".opus", ".wma"}
IMAGE = {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp"}
ALL = VIDEO | AUDIO | IMAGE
PROGRAM = {".exe", ".msi", ".appimage", ".deb", ".rpm", ".flatpak", ".flatpakref", ".apk", ".dmg", ".pkg", ".bat", ".cmd", ".ps1", ".sh", ".jar"}
ARCHIVE = {".zip", ".rar", ".7z", ".tar", ".gz", ".tgz", ".xz", ".bz2", ".zst", ".iso", ".img", ".cab"}
DOC = {".pdf", ".txt", ".md", ".doc", ".docx", ".odt", ".rtf", ".xls", ".xlsx", ".ods", ".csv", ".ppt", ".pptx", ".epub", ".json", ".log", ".nfo", ".srt", ".ass", ".sub"}
THUMBS = Path(os.environ.get("XMS_THUMBS", "/thumbs" if Path("/thumbs").is_dir() else "/tmp/xms-thumbs"))
FFMPEG = shutil.which("ffmpeg")
THUMB_SIZES = (160, 240, 360, 520)
thumb_sem = threading.Semaphore(3)     # gamla laptopen: högst tre bilder åt gången
MIME = {".mkv": "video/x-matroska", ".flac": "audio/flac", ".ts": "video/mp2t", ".m2ts": "video/mp2t",
        ".m4v": "video/mp4", ".opus": "audio/ogg", ".webm": "video/webm", ".wma": "audio/x-ms-wma",
        ".wmv": "video/x-ms-wmv", ".avi": "video/x-msvideo"}
DLNA_PN = {".mp4": "AVC_MP4_HP_HD_AAC", ".mp3": "MP3", ".jpg": "JPEG_LRG", ".jpeg": "JPEG_LRG"}
UDN = "uuid:" + str(uuid.uuid5(uuid.NAMESPACE_DNS, "xhu-media-" + socket.gethostname() + NAME))
SEG_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}\.(m3u8|ts|m4s|mp4)$")
MAX_SEG = 64 * 1024 * 1024
KEEP_SEGS = 30
STARTED = time.time()
UPDATE_ID = [int(STARTED) % 100000]


def parse_libs():
    raw = os.environ.get("XMS_LIBS", "").strip()
    out = []
    for part in raw.split(";"):
        if "=" not in part:
            continue
        n, p = part.split("=", 1)
        n, p = n.strip(), p.strip()
        if n and p:
            out.append({"name": n, "path": Path(p).expanduser()})
    if not out:
        out = [{"name": "Media", "path": Path.home() / "Videos"}]
    return out


LIBS = parse_libs()


def auto_libs():
    """Mappar man själv har skapat i Filer blir egna bibliotek (XMS_AUTO = mappen som alla bibliotek ligger i)."""
    root = os.environ.get("XMS_AUTO", "").strip()
    if not root or not Path(root).is_dir():
        return
    have = {str(l["path"].resolve()) for l in LIBS if l["path"].exists()} | {str(l["path"]) for l in LIBS}
    try:
        for d in sorted(Path(root).iterdir(), key=lambda x: x.name.lower()):
            if d.is_dir() and not d.name.startswith(".") and d.name not in ("lost+found", "xhu-appar") and \
                    str(d) not in have and str(d.resolve()) not in have:
                LIBS.append({"name": d.name, "path": d})
    except OSError:
        pass


auto_libs()

# ---- sökregister: alla filer i alla bibliotek, byggs om var tionde minut i bakgrunden
IDX = {"items": [], "built": 0, "busy": False}


def index_build():
    if IDX["busy"]:
        return
    IDX["busy"] = True
    items = []
    try:
        for i, l in enumerate(LIBS):
            if not l["path"].is_dir():
                continue
            base = l["path"].resolve()
            for root, dirs, files in os.walk(base):
                dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("lost+found", "xhu-appar", "xhu-server-backup",
                                                                                "$RECYCLE.BIN", "System Volume Information")]
                for fn in files:
                    if fn.startswith("."):
                        continue
                    x = Path(root) / fn
                    try:
                        st = x.stat()
                    except OSError:
                        continue
                    items.append((i, rel_of(base, x), fn.lower(), st.st_size, int(st.st_mtime)))
                    if len(items) >= 600000:
                        raise StopIteration
    except StopIteration:
        pass
    IDX.update(items=items, built=time.time(), busy=False)


def index_loop():
    while True:
        try:
            index_build()
        except Exception as e:  # noqa: BLE001
            IDX["busy"] = False
            print("index:", e, flush=True)
        time.sleep(600)


def local_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def base_url(host=None):
    return f"http://{host or local_ip()}:{PORT}"


def esc(s):
    return html.escape(str(s), quote=True)


def mime(p):
    ext = p.suffix.lower()
    return MIME.get(ext) or mimetypes.guess_type(p.name)[0] or "application/octet-stream"


def kind(p):
    e = p.suffix.lower()
    return ("video" if e in VIDEO else "audio" if e in AUDIO else "image" if e in IMAGE else
            "program" if e in PROGRAM else "archive" if e in ARCHIVE else "doc" if e in DOC else "other")


def upnp_class(p):
    return {"video": "object.item.videoItem", "audio": "object.item.audioItem.musicTrack",
            "image": "object.item.imageItem.photo"}.get(kind(p), "object.item")


def lib_path(idx, rel=""):
    """Säker sökväg inne i ett bibliotek, eller None."""
    try:
        base = LIBS[int(idx)]["path"].resolve()
    except (ValueError, IndexError, OSError):
        return None, None
    try:
        p = (base / unquote(rel).lstrip("/")).resolve()
        p.relative_to(base)
    except (ValueError, OSError):
        return base, None
    return base, p


def rel_of(base, p):
    return "" if p == base else str(p.relative_to(base)).replace("\\", "/")


HIDE = {"lost+found", "xhu-appar", "xhu-server-backup", "$RECYCLE.BIN", "System Volume Information"}


def listing(p, everything=False):
    """Mappar och filer. TV:n (DLNA) får bara media, webbsidan får allt (program, packade filer, dokument …)."""
    try:
        items = sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
    except OSError:
        return []
    return [x for x in items if not x.name.startswith(".") and x.name not in HIDE and
            (x.is_dir() or everything or x.suffix.lower() in ALL)]


def thumb(f, size):
    """Liten JPEG av en bild eller en bildruta ur en film (ffmpeg), sparad så att den bara görs en gång."""
    if not FFMPEG or kind(f) not in ("image", "video"):
        return None
    try:
        st = f.stat()
    except OSError:
        return None
    key = hashlib.sha1(f"{f}|{st.st_size}|{int(st.st_mtime)}|{size}".encode()).hexdigest()
    out = THUMBS / key[:2] / (key + ".jpg")
    if out.exists():
        return out
    if not thumb_sem.acquire(timeout=45):
        return None
    try:
        if out.exists():
            return out
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix(".tmp.jpg")
        vf = f"scale='min({size},iw)':-2"
        if kind(f) == "video":
            # en bildruta en bit in i filmen (inte svarta förtexterna); funkar inte det – första bildrutan
            tries = [["-ss", "30", "-i", str(f)], ["-i", str(f)]]
        else:
            tries = [["-i", str(f)]]
        for t in tries:
            cmd = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *t, "-frames:v", "1", "-vf", vf, "-q:v", "5", str(tmp)]
            try:
                subprocess.run(cmd, timeout=40, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except (OSError, subprocess.TimeoutExpired):
                continue
            if tmp.exists() and tmp.stat().st_size > 0:
                os.replace(tmp, out)
                return out
        return None
    finally:
        thumb_sem.release()


# ---------------------------------------------------------------- live

def live_playlist():
    return LIVE / "live.m3u8"


def live_on():
    f = live_playlist()
    try:
        return time.time() - f.stat().st_mtime < 12
    except OSError:
        return False


def prune_live():
    segs = sorted((f for f in LIVE.iterdir() if f.suffix in (".ts", ".m4s")), key=lambda f: f.stat().st_mtime)
    for f in segs[:-KEEP_SEGS]:
        try:
            f.unlink()
        except OSError:
            pass


def clear_live():
    for f in LIVE.iterdir():
        try:
            f.unlink()
        except OSError:
            pass


# ---------------------------------------------------------------- DLNA

def oid(idx, base, p):
    r = rel_of(base, p)
    return f"lib:{idx}" if not r else f"lib:{idx}:{quote(r, safe='')}"


def resolve_oid(o):
    if o == "0":
        return "root", None, None, None
    m = re.fullmatch(r"lib:(\d+)(?::(.*))?", o)
    if not m:
        return None, None, None, None
    base, p = lib_path(m.group(1), m.group(2) or "")
    if p is None or not p.exists():
        return None, None, None, None
    return ("dir" if p.is_dir() else "file"), int(m.group(1)), base, p


def media_url(idx, base, p, host):
    return f"{base_url(host)}/media/{idx}/{quote(rel_of(base, p), safe='/')}"


def protocol_info(p):
    pn = DLNA_PN.get(p.suffix.lower())
    flags = "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"
    return f"http-get:*:{mime(p)}:" + (f"DLNA.ORG_PN={pn};" if pn else "") + flags


def didl_container(o, parent, title, count):
    return (f'<container id="{esc(o)}" parentID="{esc(parent)}" restricted="1" childCount="{count}">'
            f'<dc:title>{esc(title)}</dc:title><upnp:class>object.container.storageFolder</upnp:class></container>')


def didl_item(o, parent, p, url):
    try:
        size = p.stat().st_size
    except OSError:
        size = 0
    return (f'<item id="{esc(o)}" parentID="{esc(parent)}" restricted="1"><dc:title>{esc(p.stem)}</dc:title>'
            f'<upnp:class>{upnp_class(p)}</upnp:class><res protocolInfo="{esc(protocol_info(p))}" size="{size}">'
            f'{esc(url)}</res></item>')


def browse(o, flag, start, count, host):
    typ, idx, base, p = resolve_oid(o)
    rows = []
    if typ is None:
        return None
    if flag == "BrowseMetadata":
        if typ == "root":
            rows.append(didl_container("0", "-1", NAME, len(LIBS)))
        elif typ == "dir":
            parent = "0" if p == base else oid(idx, base, p.parent)
            title = LIBS[idx]["name"] if p == base else p.name
            rows.append(didl_container(oid(idx, base, p), parent, title, len(listing(p))))
        else:
            rows.append(didl_item(oid(idx, base, p), oid(idx, base, p.parent), p, media_url(idx, base, p, host)))
        total = 1
    else:
        if typ == "root":
            kids = []
            for i, l in enumerate(LIBS):
                b = l["path"].resolve() if l["path"].exists() else l["path"]
                kids.append(("c", f"lib:{i}", "0", l["name"], len(listing(b)) if l["path"].exists() else 0))
        elif typ == "dir":
            me = oid(idx, base, p)
            kids = []
            for x in listing(p):
                if x.is_dir():
                    kids.append(("c", oid(idx, base, x), me, x.name, 0))
                else:
                    kids.append(("i", oid(idx, base, x), me, x, idx, base))
        else:
            kids = []
        total = len(kids)
        page = kids[start:start + count] if count > 0 else kids[start:]
        for k in page:
            if k[0] == "c":
                rows.append(didl_container(k[1], k[2], k[3], k[4]))
            else:
                rows.append(didl_item(k[1], k[2], k[3], media_url(k[4], k[5], k[3], host)))
    didl = ('<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
            'xmlns:dlna="urn:schemas-dlna-org:metadata-1-0/">' + "".join(rows) + "</DIDL-Lite>")
    return didl, len(rows), total


def soap(action, service, inner):
    return ('<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
            's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
            f'<u:{action}Response xmlns:u="urn:schemas-upnp-org:service:{service}:1">{inner}</u:{action}Response>'
            '</s:Body></s:Envelope>')


def soap_fault(code=401, text="Invalid Action"):
    return ('<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
            's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><s:Fault><faultcode>s:Client</faultcode>'
            '<faultstring>UPnPError</faultstring><detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0">'
            f'<errorCode>{code}</errorCode><errorDescription>{text}</errorDescription></UPnPError></detail>'
            '</s:Fault></s:Body></s:Envelope>')


def device_xml():
    return f'''<?xml version="1.0" encoding="utf-8"?>
<root xmlns="urn:schemas-upnp-org:device-1-0" xmlns:dlna="urn:schemas-dlna-org:device-1-0">
<specVersion><major>1</major><minor>0</minor></specVersion>
<device>
<deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType>
<dlna:X_DLNADOC>DMS-1.50</dlna:X_DLNADOC>
<friendlyName>{esc(NAME)}</friendlyName>
<manufacturer>xhu gaming</manufacturer><manufacturerURL>https://xhution.github.io</manufacturerURL>
<modelName>XHU Media Server</modelName><modelNumber>{VERSION}</modelNumber>
<UDN>{UDN}</UDN>
<presentationURL>/</presentationURL>
<iconList><icon><mimetype>image/png</mimetype><width>120</width><height>120</height><depth>24</depth><url>/xhu/logo.png</url></icon></iconList>
<serviceList>
<service><serviceType>urn:schemas-upnp-org:service:ContentDirectory:1</serviceType><serviceId>urn:upnp-org:serviceId:ContentDirectory</serviceId>
<SCPDURL>/ContentDirectory.xml</SCPDURL><controlURL>/control/ContentDirectory</controlURL><eventSubURL>/event/ContentDirectory</eventSubURL></service>
<service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><serviceId>urn:upnp-org:serviceId:ConnectionManager</serviceId>
<SCPDURL>/ConnectionManager.xml</SCPDURL><controlURL>/control/ConnectionManager</controlURL><eventSubURL>/event/ConnectionManager</eventSubURL></service>
</serviceList>
</device></root>'''


def scpd(actions):
    acts = "".join(f"<action><name>{a}</name></action>" for a in actions)
    return ('<?xml version="1.0" encoding="utf-8"?><scpd xmlns="urn:schemas-upnp-org:service-1-0">'
            f'<specVersion><major>1</major><minor>0</minor></specVersion><actionList>{acts}</actionList>'
            '<serviceStateTable/></scpd>')


CD_SCPD = scpd(["Browse", "GetSystemUpdateID", "GetSortCapabilities", "GetSearchCapabilities"])
CM_SCPD = scpd(["GetProtocolInfo", "GetCurrentConnectionIDs", "GetCurrentConnectionInfo"])


# ---------------------------------------------------------------- SSDP

SSDP_ADDR = ("239.255.255.250", 1900)
TYPES = ["upnp:rootdevice", "urn:schemas-upnp-org:device:MediaServer:1",
         "urn:schemas-upnp-org:service:ContentDirectory:1", "urn:schemas-upnp-org:service:ConnectionManager:1"]


def usn(st):
    return UDN if st == UDN else f"{UDN}::{st}"


def ssdp_msg(kind_, st, host):
    loc = f"{base_url(host)}/device.xml"
    srv = f"Linux UPnP/1.0 XHU-Media/{VERSION}"
    if kind_ == "reply":
        return (f"HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\nDATE: {time.strftime('%a, %d %b %Y %H:%M:%S GMT', time.gmtime())}\r\n"
                f"EXT:\r\nLOCATION: {loc}\r\nSERVER: {srv}\r\nST: {st}\r\nUSN: {usn(st)}\r\nContent-Length: 0\r\n\r\n")
    nts = "ssdp:alive" if kind_ == "alive" else "ssdp:byebye"
    extra = f"CACHE-CONTROL: max-age=1800\r\nLOCATION: {loc}\r\nSERVER: {srv}\r\n" if kind_ == "alive" else ""
    return f"NOTIFY * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\n{extra}NT: {st}\r\nNTS: {nts}\r\nUSN: {usn(st)}\r\n\r\n"


def ssdp_notify(kind_):
    host = local_ip()
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 4)
    try:
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(host))
    except OSError:
        pass
    for st in [UDN] + TYPES:
        try:
            s.sendto(ssdp_msg(kind_, st, host).encode(), SSDP_ADDR)
        except OSError:
            pass
    s.close()


def ssdp_announcer():
    while True:
        ssdp_notify("alive")
        time.sleep(60)


def ssdp_listener():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        s.bind(("", 1900))
        s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                     struct.pack("4s4s", socket.inet_aton(SSDP_ADDR[0]), socket.inet_aton("0.0.0.0")))
    except OSError as e:
        print("SSDP: kan inte lyssna på port 1900:", e, flush=True)
        return
    while True:
        try:
            data, addr = s.recvfrom(4096)
        except OSError:
            continue
        txt = data.decode(errors="ignore")
        if not txt.startswith("M-SEARCH"):
            continue
        m = re.search(r"^ST:\s*(.+?)\s*$", txt, re.M | re.I)
        if not m:
            continue
        want = m.group(1)
        sts = [UDN] + TYPES if want == "ssdp:all" else [want] if want in TYPES or want == UDN else []
        host = local_ip()
        for st in sts:
            try:
                s.sendto(ssdp_msg("reply", st, host).encode(), addr)
            except OSError:
                pass


# ---------------------------------------------------------------- HTTP

class H(BaseHTTPRequestHandler):
    server_version = f"XHU-Media/{VERSION}"
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def host(self):
        h = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
        return h if re.fullmatch(r"[A-Za-z0-9.\-]{1,253}", h or "") else local_ip()

    def out(self, body, ctype="text/plain; charset=utf-8", code=200, extra=None):
        if isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def jsn(self, obj, code=200):
        self.out(json.dumps(obj, ensure_ascii=False), "application/json; charset=utf-8", code)

    def file(self, f, ctype=None, cache=True):
        try:
            data = f.read_bytes()
        except OSError:
            return self.out("hittades inte", code=404)
        self.out(data, ctype or mime(f), extra={"Cache-Control": "max-age=3600"} if cache else None)

    def read_body(self, limit):
        if "chunked" in (self.headers.get("Transfer-Encoding") or "").lower():
            buf = bytearray()
            while True:
                line = self.rfile.readline(64)
                try:
                    n = int(line.split(b";")[0].strip() or b"0", 16)
                except ValueError:
                    raise ValueError("trasig chunk")
                if n == 0:
                    while self.rfile.readline(1024) not in (b"\r\n", b"\n", b""):
                        pass
                    return bytes(buf)
                if len(buf) + n > limit:
                    raise ValueError("för stor")
                buf += self.rfile.read(n)
                self.rfile.readline(4)
        n = int(self.headers.get("Content-Length") or 0)
        if n > limit:
            raise ValueError("för stor")
        return self.rfile.read(n) if n else b""

    # --- GET/HEAD
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        u = urlparse(self.path)
        p = u.path
        q = parse_qs(u.query)
        if p in ("/", "/index.html"):
            return self.file(STATIC / "index.html", "text/html; charset=utf-8", cache=False)
        if p == "/live":
            return self.file(STATIC / "live.html", "text/html; charset=utf-8", cache=False)
        if p.startswith("/static/") and re.fullmatch(r"/static/[A-Za-z0-9_.-]+", p):
            return self.file(STATIC / p[8:])
        if p.startswith("/xhu/") and re.fullmatch(r"/xhu/[A-Za-z0-9_.-]+\.(png|otf|svg)", p):
            return self.file(XHUWEB / p[5:])
        if p == "/device.xml":
            return self.out(device_xml(), 'text/xml; charset="utf-8"')
        if p == "/ContentDirectory.xml":
            return self.out(CD_SCPD, 'text/xml; charset="utf-8"')
        if p == "/ConnectionManager.xml":
            return self.out(CM_SCPD, 'text/xml; charset="utf-8"')
        if p == "/api/status":
            return self.jsn({"name": NAME, "version": VERSION, "ip": local_ip(), "port": PORT, "thumbs": bool(FFMPEG),
                             "live": live_on(), "live_enabled": bool(KEY), "uptime": int(time.time() - STARTED),
                             "libraries": [{"id": i, "name": l["name"], "ok": l["path"].is_dir(),
                                            "count": len(listing(l["path"])) if l["path"].is_dir() else 0}
                                           for i, l in enumerate(LIBS)]})
        if p == "/api/browse":
            return self.api_browse(q)
        if p == "/api/search":
            return self.api_search(q)
        if p.startswith("/hls/"):
            name = p[5:]
            if not SEG_RE.match(name):
                return self.out("fel namn", code=400)
            f = LIVE / name
            if not f.exists():
                return self.out("sändningen har inte börjat", code=404)
            ct = "application/vnd.apple.mpegurl" if name.endswith(".m3u8") else "video/mp2t"
            return self.file(f, ct, cache=False)
        if p.startswith("/media/"):
            return self.media(p)
        if p.startswith("/thumb/"):
            parts = p.split("/", 3)
            base, f = lib_path(parts[2], parts[3]) if len(parts) == 4 else (None, None)
            if f is None or not f.is_file():
                return self.out("hittades inte", code=404)
            try:
                want = int((q.get("s") or ["240"])[0])
            except ValueError:
                want = 240
            size = min(THUMB_SIZES, key=lambda x: abs(x - want))
            t = thumb(f, size)
            if not t:
                return self.out("ingen miniatyr", code=404)
            return self.file(t, "image/jpeg")
        return self.out("hittades inte", code=404)

    def api_browse(self, q):
        idx = (q.get("l") or ["0"])[0]
        base, p = lib_path(idx, (q.get("p") or [""])[0])
        if p is None or not p.is_dir():
            return self.jsn({"error": "Mappen finns inte"}, 404)
        items = []
        for x in listing(p, everything=True):
            r = rel_of(base, x)
            if x.is_dir():
                items.append({"type": "dir", "name": x.name, "path": r})
            else:
                try:
                    st = x.stat()
                except OSError:
                    continue
                u = quote(r, safe='/')
                items.append({"type": kind(x), "name": x.name, "path": r, "size": st.st_size, "mtime": int(st.st_mtime),
                              "url": f"/media/{int(idx)}/{u}", "mime": mime(x),
                              "thumb": f"/thumb/{int(idx)}/{u}" if kind(x) in ("image", "video") else ""})
        return self.jsn({"library": LIBS[int(idx)]["name"], "path": rel_of(base, p), "items": items})

    def api_search(self, q):
        term = (q.get("q") or [""])[0].strip().lower()
        if len(term) < 2:
            return self.jsn({"items": []})
        if not IDX["built"] and not IDX["busy"]:
            index_build()
        words = term.split()[:6]
        lager = next((i for i, l in enumerate(LIBS) if l["name"] == "Lager"), -1)
        res, seen = [], set()
        # samma fil i Lager och på en USB-disk visas en gång – Lager först
        for i, r, low, size, mtime in sorted(IDX["items"], key=lambda x: x[0] != lager):
            hay = (LIBS[i]["name"] + "/" + r).lower()
            if not all(w in hay for w in words):
                continue
            key = (low, size, mtime)
            if key in seen:
                continue
            seen.add(key)
            p = Path(r)
            u = quote(r, safe="/")
            k = kind(p)
            res.append({"type": k, "name": p.name, "path": r, "size": size, "mtime": mtime,
                        "library": LIBS[i]["name"] + (" · " + str(p.parent) if str(p.parent) != "." else ""),
                        "url": f"/media/{i}/{u}", "mime": mime(p), "thumb": f"/thumb/{i}/{u}" if k in ("image", "video") else ""})
            if len(res) >= 300:
                break
        return self.jsn({"items": res, "indexed": len(IDX["items"]), "busy": IDX["busy"]})

    def media(self, p):
        parts = p.split("/", 3)
        if len(parts) < 4:
            return self.out("hittades inte", code=404)
        base, f = lib_path(parts[2], parts[3])
        if f is None or not f.is_file() or f.name.startswith(".") or any(x in HIDE for x in f.parts):
            return self.out("hittades inte", code=404)
        size = f.stat().st_size
        a, b, code = 0, size - 1, 200
        rng = self.headers.get("Range")
        if rng:
            m = re.fullmatch(r"bytes=(\d*)-(\d*)", rng.strip())
            if not m or (not m.group(1) and not m.group(2)):
                return self.out("", code=416, extra={"Content-Range": f"bytes */{size}"})
            if m.group(1):
                a = int(m.group(1))
                if m.group(2):
                    b = min(int(m.group(2)), size - 1)
            else:
                a = max(0, size - int(m.group(2)))
            if a >= size or a > b:
                return self.out("", code=416, extra={"Content-Range": f"bytes */{size}"})
            code = 206
        ln = b - a + 1
        self.send_response(code)
        self.send_header("Content-Type", mime(f))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(ln))
        self.send_header("transferMode.dlna.org", "Interactive" if kind(f) == "image" else "Streaming")
        self.send_header("contentFeatures.dlna.org", protocol_info(f).split(":", 3)[3])
        if code == 206:
            self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
        self.end_headers()
        if self.command == "HEAD":
            return
        try:
            with f.open("rb") as fh:
                fh.seek(a)
                rem = ln
                while rem:
                    chunk = fh.read(min(rem, 1 << 20))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    rem -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    # --- PUT/POST/DELETE
    def ingest(self):
        m = re.fullmatch(r"/ingest/([^/]+)/([^/]+)", urlparse(self.path).path)
        if not m or not KEY or not hmac.compare_digest(m.group(1), KEY):
            self.close_connection = True
            return self.out("nekad", code=403)
        name = m.group(2)
        if not SEG_RE.match(name):
            return self.out("fel namn", code=400)
        if self.command == "DELETE":
            try:
                (LIVE / name).unlink()
            except OSError:
                pass
            return self.out("ok")
        try:
            data = self.read_body(MAX_SEG)
        except ValueError as e:
            self.close_connection = True
            return self.out(str(e), code=413)
        tmp = LIVE / (".tmp-" + name)
        tmp.write_bytes(data)
        os.replace(tmp, LIVE / name)
        if name.endswith(".m3u8"):
            prune_live()
        return self.out("ok", code=201)

    def do_PUT(self):
        return self.ingest()

    def do_DELETE(self):
        return self.ingest()

    def do_POST(self):
        path = urlparse(self.path).path
        if path.startswith("/ingest/"):
            return self.ingest()
        if path == "/api/live/stop":
            # bara från sändaren (med nyckel) – rensar gammal bild
            try:
                body = json.loads(self.read_body(4096) or b"{}")
            except (ValueError, json.JSONDecodeError):
                body = {}
            if not KEY or not hmac.compare_digest(str(body.get("key", "")), KEY):
                return self.jsn({"ok": False}, 403)
            clear_live()
            return self.jsn({"ok": True})
        try:
            body = self.read_body(65536).decode(errors="ignore")
        except ValueError:
            return self.out("för stor", code=413)
        action = (self.headers.get("SOAPACTION") or "").strip('"').rsplit("#", 1)[-1]

        def tag(t, d=""):
            mm = re.search(fr"<(?:\w+:)?{t}[^>]*>(.*?)</(?:\w+:)?{t}>", body, re.S)
            return html.unescape(mm.group(1)).strip() if mm else d

        x = 'text/xml; charset="utf-8"'
        if path == "/control/ContentDirectory":
            if action == "Browse":
                try:
                    start = max(0, int(tag("StartingIndex", "0") or 0))
                    count = max(0, int(tag("RequestedCount", "0") or 0))
                except ValueError:
                    start, count = 0, 0
                r = browse(tag("ObjectID", "0"), tag("BrowseFlag", "BrowseDirectChildren"), start, count, self.host())
                if r is None:
                    return self.out(soap_fault(701, "No such object"), x, 500)
                didl, n, total = r
                return self.out(soap("Browse", "ContentDirectory",
                                     f"<Result>{esc(didl)}</Result><NumberReturned>{n}</NumberReturned>"
                                     f"<TotalMatches>{total}</TotalMatches><UpdateID>{UPDATE_ID[0]}</UpdateID>"), x)
            if action == "GetSystemUpdateID":
                return self.out(soap(action, "ContentDirectory", f"<Id>{UPDATE_ID[0]}</Id>"), x)
            if action == "GetSortCapabilities":
                return self.out(soap(action, "ContentDirectory", "<SortCaps>dc:title</SortCaps>"), x)
            if action == "GetSearchCapabilities":
                return self.out(soap(action, "ContentDirectory", "<SearchCaps></SearchCaps>"), x)
        if path == "/control/ConnectionManager":
            if action == "GetProtocolInfo":
                src = ",".join(sorted({f"http-get:*:{m_}:*" for m_ in list(MIME.values()) + ["video/mp4", "audio/mpeg", "image/jpeg", "image/png"]}))
                return self.out(soap(action, "ConnectionManager", f"<Source>{esc(src)}</Source><Sink></Sink>"), x)
            if action == "GetCurrentConnectionIDs":
                return self.out(soap(action, "ConnectionManager", "<ConnectionIDs>0</ConnectionIDs>"), x)
            if action == "GetCurrentConnectionInfo":
                return self.out(soap(action, "ConnectionManager",
                                     "<RcsID>-1</RcsID><AVTransportID>-1</AVTransportID><ProtocolInfo></ProtocolInfo>"
                                     "<PeerConnectionManager></PeerConnectionManager><PeerConnectionID>-1</PeerConnectionID>"
                                     "<Direction>Output</Direction><Status>OK</Status>"), x)
        return self.out(soap_fault(), x, 500)

    def do_SUBSCRIBE(self):
        self.out("", extra={"SID": "uuid:" + str(uuid.uuid4()), "TIMEOUT": "Second-1800"})

    def do_UNSUBSCRIBE(self):
        self.out("")


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    clear_live()
    srv = Server(("0.0.0.0", PORT), H)
    print(f"{NAME} {VERSION} -> {base_url()}  (live: {'på' if KEY else 'av'})", flush=True)
    for l in LIBS:
        print(f"  bibliotek {l['name']}: {l['path']} {'' if l['path'].is_dir() else '(saknas)'}", flush=True)
    threading.Thread(target=index_loop, daemon=True).start()
    if os.environ.get("XMS_NO_SSDP") != "1":
        threading.Thread(target=ssdp_listener, daemon=True).start()
        threading.Thread(target=ssdp_announcer, daemon=True).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if os.environ.get("XMS_NO_SSDP") != "1":
            ssdp_notify("byebye")


if __name__ == "__main__":
    import signal
    signal.signal(signal.SIGTERM, lambda *a: sys.exit(0))
    main()
