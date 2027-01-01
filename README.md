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

## Installera på en riktig dator (t.ex. MSI GT72)
1. Ladda ner ISO:n från [xhution.github.io/xhu-gaming-server](https://xhution.github.io/xhu-gaming-server/) (vanlig eller NVIDIA) och skriv den till en USB-sticka. Servern finns på stickan, så det behövs inget internet. Det går också att använda xhu gaming OS-USB:n, men då hämtas servern från internet.
2. Starta datorn från stickan. **Installera xhu gaming server** öppnas av sig själv.
3. Välj disk och version. **NVIDIA GTX 900/1000** för GTX 980M (stäng av Secure Boot i BIOS). Skriv diskens namn för att bekräfta.
4. När terminalen säger **Klart**: ta ur USB-stickan och starta om.

Installationen använder `bootc install to-disk`. Hela disken raderas. USB-stickan du startade från och diskar som används går inte att välja.

## Testa i VMware
1. Gå till **Actions → Bygg xhu server-disk för VMware** och ladda ner `xhu-gaming-server-vmware` från senaste körningen. Packa upp zip-filen, så får du `xhu-gaming-server.vmdk`.
2. I VMware: **Create a New Virtual Machine → Custom → I will install the operating system later → Linux, Fedora 64-bit**. Välj 2 processorer, 4 GB RAM och nätverk **Bridged**, så att den syns i hemnätverket.
3. Vid **Select a Disk**: välj **Use an existing virtual disk** och peka på `xhu-gaming-server.vmdk`. Svara **Keep Existing Format** om VMware frågar.
4. Starta VM:en. Efter en stund visar skärmen adress och **parningskod**.
5. På speldatorn: Portal → Hantera xhu → **xhu Server**, skriv koden. I mobilen: öppna adressen och skriv koden där.

Logga in på servern med **Ctrl+Alt+F3**. Användaren är `xhu` och det tillfälliga lösenordet `xhu`. Du måste byta lösenord direkt. SSH tar bara nycklar, så det tillfälliga lösenordet går inte att använda över nätverket.

## Appar
Slå på appar från **xhu Server** på speldatorn eller från webbsidan i mobilen. Varje app körs i en egen container (podman/Quadlet) och uppdateras automatiskt. Datan sparas i `/var/srv/xhu/Appar/<app>` och finns kvar om du tar bort appen, om du inte väljer att ta bort den också.

| App | Vad | Port |
|---|---|---|
| **Mediaserver** (Jellyfin) | Filmer, musik, klipp och inspelningar från `Filer` i TV:n och mobilen | 8096 |
| **XHU Media Server** (din egen) | DLNA till TV:n, webbspelare i xhu-stil, sök, och **xhu Live**: speldatorn sänder skärm och ljud som syns på `/live` i mobilen, TV:n eller en annan dator | 8090 |
| **CS2-server** | Din egen Counter-Strike 2-server dygnet runt. Spelläge, karta, lösenord och Steam-token ställs in i appen. Behöver 65 GB. | 27015 |
| **CS2 Manager (ditt eget)** | Ditt eget [CS2 Manager](https://github.com/xhution/cs2-manager) (privat) med profiler, CounterStrikeSharp och plugins. Hämtas från ditt repo med en GitHub-nyckel som du fyller i på servern. | 27015 |
| **xhu AI** (Ollama + Open WebUI) | AI-chatt som alltid är igång. Använder grafikkortet i NVIDIA-versionen. | 3000 |
| **XHU Music** (ytmbot) | YouTube Music dygnet runt: lyssna och sök i webbläsaren, spela i Discord. ytm-rs körs utan skärm i containern (`runtime/ytmbot`). | 7789 |

Brandväggen öppnar appens portar bara när appen är på. CS2-servern och CS2 Manager kan inte vara på samtidigt, eftersom båda använder port 27015.

**CS2 Manager:** körs i `xhu-cs2m-runtime`, en liten Ubuntu-container med systemd (`runtime/cs2m`). Den innehåller ingen kod från CS2 Manager. Vid varje start hämtas ditt repo med nyckeln som en HTTP-header, så nyckeln sparas aldrig i git. Första gången körs `linux/cs2manager.sh install` med svaren från appens inställningar. Knapparna **Starta om CS2**, **Uppdatera CS2** och **Installera CounterStrikeSharp** kör managerns egna kommandon. Byt profil under **Inställningar**.

## Så fungerar det
**Kontakten med xhu gaming OS sköter sig själv:**
- Servern har en fast identitet. Byter den IP-adress hittar speldatorn den igen automatiskt.
- Speldatorn hittar servern på tre sätt: mDNS, namnet `xhu-server.local` och, om inget annat fungerar, en snabb sökning i hemnätverket (ungefär 1 sekund).
- Bakgrundstjänsten `xhu-server-link` på speldatorn skickar ett hjärtslag var 10:e sekund. Du får ett besked om servern inte svarar på 90 sekunder och när den är tillbaka.
- När en ny server dyker upp i nätverket frågar xhu OS själv om du vill para ihop.
- **Krypterat:** xhu gaming OS pratar med servern via TLS (port 8443) och kommer ihåg serverns fingeravtryck från parningen. Svarar en annan dator på adressen skickas ingenting dit.
- **Besked i realtid:** "Servern har startat", "Disken börjar bli full", "Servern är varm" och "Ny enhet parad" dyker upp direkt på speldatorn.
- **Filer som i Dolphin:** efter parningen finns **xhu Server** i Dolphins sidopanel – utan lösenord. Speldatorn får en egen nyckel som bara ger tillgång till `Filer` (SFTP, inget skal). Högerklicka på en fil → **Skicka till xhu Server** så hamnar den i `Filer/Inkommande`.
- Servern vet vilka datorer som är igång (● på skärmen) och sparar deras nätverkskort, så att den senare kan väcka speldatorn.

- `xhu-serverd` – webbsida och API på port 8484. Koden byts var 10:e minut och efter varje parning. Fem fel i rad från samma enhet låser parningen i 10 minuter.
- `xhu-kiosk` – serverns egen skärm i helskärm och xhu-stil: adress, parningskod, processor, temperatur, minne, disk, grafikkort, vilka enheter som är anslutna och de senaste beskeden. Skärmen dämpas efter 10 minuter utan nytt och vaknar av ett besked eller en knapptryckning. Ingen inloggning behövs.
- `xhu-console@tty2` – textskärmen med adress, kod, tjänster och appar med adresser. **Ctrl+Alt+F2** från den grafiska skärmen, **Alt+F1** tillbaka. Startar också på tty1 om den grafiska inte kan starta. Inloggning på **Ctrl+Alt+F3** (Alt+F3 från texten).
- Servern syns i nätverket som `xhu-server.local` och annonserar `_xhu-server._tcp` (mDNS).
- Locket kan stängas – servern somnar aldrig. Strömknappen stänger av den säkert.
- Uppdaterar sig själv på natten (04:30). Du kan också söka och uppdatera direkt från xhu Server på speldatorn eller i mobilen.
- **Styr servern** från speldatorn eller mobilen: byt namn, uppdatera, starta om, stäng av.
- **Väck speldatorn:** mobilens webbsida har en **Väck**-knapp för avstängda datorer (Wake-on-LAN). Slå på väckning i xhu Server på speldatorn och **Wake on LAN** i speldatorns BIOS.
- **Felsök** (i xhu Server, eller `xhu-server doctor`) kollar nätverk, mDNS, brandvägg, kryptering, filåtkomst, väckning, klocka, internet, disk och temperatur, och säger hur du rättar varje fel.
- Två varianter: `xhu-gaming-server` och `xhu-gaming-server-nvidia` (NVIDIA 580 för GTX 900/1000).

Webbsidan använder vanlig HTTP i hemnätverket. Öppna inte port 8484 mot internet.

### XHU Media Server och xhu Live

`usr/share/xhu-server/xmedia/server.py` är Joachims XHU Media Server (v2 för Windows) omgjord för servern –
bara Pythons standardbibliotek, körs i `python:3.13-alpine`. Biblioteken är `Filer/Media`, `Klipp`,
`Inspelningar` och `Inkommande` (skrivskyddat). DLNA med sidvis bläddring, SSDP-annonsering, spolning (Range),
webbsida med sök och spelare, och livesändning som tas emot som HLS via HTTP PUT till `/ingest/<nyckel>/`.

På speldatorn: `xhu-server live` (eller **xhu Live** i startmenyn / **● Sänd live** i xhu Server) kör
`gpu-screen-recorder` (NVENC, 60 FPS, skrivbordsljud) → `ffmpeg -c copy -f hls -method PUT`. Nyckeln
hämtas av den parade datorn via `/api/apps` och lämnar aldrig hemnätverket. Fördröjning: ett par sekunder.

### USB-diskar

Sätt i en USB-disk i servern så monteras den själv i `Filer/USB/<namn>` (exFAT, FAT32, NTFS, ext4, XFS, Btrfs; HFS+/ISO bara läsa).
Den syns direkt i Dolphin på speldatorn, i XHU Media Server (biblioteket *USB-diskar*) och i Jellyfin (`/media/USB`).
Styrs från **xhu Server** (USB-diskar på servern), webbsidan i mobilen och syns under *Tjänster* på serverns skärmar:
Montera, Mata ut (stänger av disken så den är säker att dra ut), namn, automatisk montering och skrivskydd.
Bara löstagbara diskar rörs – aldrig serverns egen disk – och inget formateras. NTFS som Windows inte stängt ordentligt
monteras skrivskyddat med en förklaring. Krypterade (LUKS) diskar stöds inte än.

### Spelläge, klipp och backup

- **Spelläge:** speldatorn berättar i sitt hjärtslag vilket spel som körs. Medan någon spelar går apparna med låg prioritet
  (CPUWeight/IOWeight 20) och de automatiska uppdateringarna (`bootc-fetch-apply-updates`, `podman-auto-update`) väntar
  tills spelet är slut. Serverns skärmar visar *🎮 Spelläge*. På speldatorn hålls serverns notiser inne och visas efteråt.
- **Klipp:** nya autoklipp och montage laddas upp av xhu gaming OS till `Filer/Klipp/<datorn>` var 2:a minut – aldrig under spel.
- **Backup:** varje natt (02–07, på laddare, inte under spel) packar xhu gaming OS inställningar (`~/.config`), Steam-inställningar,
  sparfiler i Proton-spel och Dokument/Bilder/Skrivbord/Musik till `Filer/Backup/<datorn>`. Hel kopia en gång i veckan, annars bara
  ändringar (GNU tar incremental). Sparas 5 veckor. Återställning packar upp vald dag i `~/xhu-återställning/<datum>` och rör
  aldrig dina nuvarande filer. Serverns skärm visar senaste backup per dator.

### Delat lager (slå ihop diskar utan formatering)

Välj USB-diskar i xhu Server eller på mobilen så visas de tillsammans i `Filer/Lager` (mergerfs). Ingenting formateras,
flyttas eller skrivs om – varje fil ligger kvar hel på sin disk, och varje disk går att läsa var för sig (även i Windows).
Nya filer hamnar på disken med mest ledigt. Lagret kan vara **skrivskyddat** (förvalt) så att inget kan ändras.
Saknas en disk visas resten och en varning. Lagret syns i Dolphin, XHU Media Server och Jellyfin (`/media/Lager`).

**Skydd (valfritt):** välj en skyddsdisk med ledigt utrymme minst lika stort som det som ligger på den fullaste disken.
Varje natt 03:30 (inte under spelläge) räknar SnapRAID fram reservdata på den, och på söndagar kontrolleras 8 % av lagret.
Inget skrivs på de andra diskarna – förteckningen ligger på servern och på skyddsdisken. **Återskapa raderade filer**
tar tillbaka filer som försvunnit sedan senaste skyddet, och en trasig disk kan återskapas till en ny.
