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

## Installera
1. Ladda ner [xhu-gaming-server.iso](https://github.com/xhution/xhu-gaming-server/releases/download/usb/xhu-gaming-server.iso) och skriv den till ett USB-minne med Fedora Media Writer eller Rufus (välj DD-läge).
2. Stäng av Secure Boot i serverns BIOS och ställ SATA på AHCI. Sätt i nätverkskabeln.
3. Starta från USB-minnet, välj disk och skriv `RADERA`. **Allt på den disken försvinner.**
4. Datorn startar om några gånger. När en sexsiffrig kod syns på skärmen öppnar du adressen som står där i mobilen och skriver koden.

Skärmen släcks efter tio minuter. Tryck på en tangent för att tända den. Locket får vara stängt.

## Så fungerar det
- **Systemet** är [uCore](https://github.com/ublue-os/ucore) med NVIDIA 580 och byggs om varje söndag. Byggs det med en annan drivrutin stoppas bygget, så att GTX 980M aldrig tappas.
- **Uppdateringar** hämtas varje natt vid 04:30. Fungerar inte den nya versionen går servern tillbaka till den förra av sig själv.
- **Varje version** installeras, paras, uppdateras och rullas tillbaka i en virtuell dator innan den publiceras.
- **Ihopkopplingen** beskrivs i [docs/protokoll.md](docs/protokoll.md).

| Mapp | Innehåll |
|---|---|
| `server/` | Tjänsten och webbsidan (Go) |
| `system/` | Filer som läggs i systemet |
| `installation/` | USB-installationen |
| `klient/` | Klienten för xhu gaming OS |
| `test/` | Provet i den virtuella datorn |

## Status
Del 1 är byggd på serverns sida. Kortet i xhu Portal och xhu Mobil återstår att lägga in i xhu gaming OS.
