# Så pratar xhu gaming OS och xhu Mobil med servern

Allt är vanlig HTTP med JSON på port 80. Servern svarar bara i hemnätverket och över Tailscale.

## 1. Hitta servern
Servern annonserar `_xhu-server._tcp` med mDNS och heter `xhu-server.local`.
`GET /api/info` kräver ingen parning:

```json
{"tjanst": "xhu-server", "api": 1, "id": "8078cc72b222410d", "namn": "xhu-server", "version": "2026.12.27.1"}
```

Spara servern på `id`. Adressen kan ändras.

## 2. Para
Koden står på serverns skärm och på webbsidan hos den som redan är parad. Den gäller i högst tio minuter och bara en gång.

`POST /api/para` med `Content-Type: application/json`:

```json
{"kod": "147784", "namn": "Speldatorn", "typ": "dator", "mac": "aa:bb:cc:dd:ee:ff"}
```

- `typ` är `dator` eller `mobil`. `webb` används av serverns egen webbsida och ger en kaka i stället för en nyckel.
- `mac` får utelämnas. Den sparas för att kunna väcka datorn (del 3).

Svaret innehåller `nyckel`. Den visas bara den här gången, så spara den.
Fel kod ger 403. Efter fem fel ger servern 429, först i en minut och sedan dubbelt så länge varje gång, upp till en timme.

## 3. Anropa
Skicka `Authorization: Bearer <nyckel>`. 401 betyder att enheten inte är parad längre.

| Anrop | Ger |
|---|---|
| `GET /api/kort` | Ett färdigt kort för xhu Portal och xhu Mobil |
| `GET /api/status` | Alla mätvärden |
| `GET /api/parkod` | Koden som gäller nu |
| `GET /api/enheter` | Parade enheter |
| `DELETE /api/enheter/{id}` | Tar bort en enhet |

Kortet:

```json
{"id": "8078cc72b222410d", "rubrik": "xhu-server", "lage": "ok", "text": "Allt fungerar",
 "lank": "http://192.168.1.50", "rader": [{"namn": "Processor", "varde": "4 %, 51 °C"}]}
```

`lage` är `ok` eller `varning`. Klienten nedan lägger till `borta` när servern inte svarar.

## Färdig klient
`klient/xhu-server-klient` är en enda Python-fil utan beroenden som gör allt ovan. xhu gaming OS kan ha med den som den är:

```
xhu-server-klient hitta
xhu-server-klient para 147784
xhu-server-klient kort
```

## Säkerhet
- Trafiken är inte krypterad. Den som redan kan avlyssna hemnätverket kan läsa nyckeln.
- Öppna aldrig port 80 i routern. Använd Tailscale för att nå servern utifrån.
- Webbsidor på internet kan inte anropa servern. Sidor på hemadresser kan det, men måste ha en nyckel.
