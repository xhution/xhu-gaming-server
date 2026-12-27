# xhu gaming server

Ett litet serversystem i xhu-stil för en gammal bärbar dator som står på dygnet runt och pratar med **[xhu gaming OS](https://github.com/xhution/xhu-gaming-os)**.

Första datorn: **MSI GT72 2QE Dominator Pro** – Intel Core i7 (4 kärnor), GTX 980M 8 GB, trådat nätverk.

## Mål
- Installeras från USB och uppdaterar sig själv (bootc, som xhu gaming OS). Inget skrivbord.
- GTX 980M kräver NVIDIA 580-serien, den sista drivrutinen för Maxwell.
- Hittar xhu gaming OS i hemnätverket och paras med en sexsiffrig kod. Syns som ett kort i xhu Portal och i xhu Mobil.
- Egen webbsida i xhu-stil (svart och lime `#BFFF00`, Inter, XG-loggan) som fungerar i mobilen.

## Delar, i den här ordningen
1. **Systemet** och ihopkopplingen med xhu OS och xhu Mobil
2. **Säkerhetskopior** av klipp och inspelningar, och **mediaserver** (XHU Media Server)
3. **Väcka speldatorn** från mobilen (Wake-on-LAN, gärna rakt in i Windows via xhu-bryggan)
4. **Spelservrar** (CS2, Minecraft) och **stream-relä** till Twitch, YouTube och Kick med NVENC
5. **Larm** i mobilen (disk full, server kraschad, nedladdning klar)

## Status
**Del 1 klar för test:** systemet, webbsidan och ihopkopplingen med xhu gaming OS.

## Testa i VMware
1. Gå till **Actions → Bygg xhu server-ISO** och ladda ner `xhu-gaming-server-iso` från senaste körningen (ett zip med ISO-filen).
2. Skapa en ny VM: Linux → Fedora 64-bit, 2 processorer, 4 GB RAM, 40 GB disk, nätverk **Bridged** (så den syns i hemnätverket).
3. Starta från ISO-filen. Installationen frågar efter **disk** och **användare** – välj VM-disken och skapa en användare med administratörsrätt.
4. Efter omstarten visar skärmen adress och **parningskod**.
5. På speldatorn: Portal → Hantera xhu → **xhu Server**, skriv koden. I mobilen: öppna adressen och skriv koden där.

## Så fungerar det
- `xhu-serverd` – webbsida och API på port 8484. Koden byts var 10:e minut och efter varje parning. Fem fel i rad från samma enhet låser parningen i 10 minuter.
- `xhu-console` – serverns skärm (tty1) med adress, kod och status. Inloggning på **Alt+F2**.
- Servern syns i nätverket som `xhu-server.local` och annonserar `_xhu-server._tcp` (mDNS).
- Locket kan stängas – servern somnar aldrig. Strömknappen stänger av den säkert.
- Uppdaterar sig själv varje natt (`bootc`).

Webbsidan använder vanlig HTTP i hemnätverket. Öppna inte port 8484 mot internet.
