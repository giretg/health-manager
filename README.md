# Egészség-wiki

Saját egészségügyi dokumentumaidból (főleg az [Egészségablakból](https://www.eeszt.gov.hu/) letöltött PDF-ekből) rendezett, forráshivatkozásos wikit épít a saját AI-előfizetéseddel. Minden adat a gépeden marad, egy sima mappában.

- **Laborértékek időrendben**, mértékegységgel, referenciatartománnyal, minden sor mögött az eredeti lelet és oldalszám.
- **Diagnózisok, gyógyszerek, orvosok, idővonal** és egy áttekintő oldal a jelenlegi állapotról.
- **Csevegés** a saját adataiddal: a válasz megmondja, melyik leletből tudja.
- **Összefoglaló orvosi vizit előtt**, nyomtatható formában.
- **Életmód-javaslatok** a tartósan eltérő értékek alapján.
- **Javítható és visszavonható:** minden változás naplózva, bármelyik visszaállítható; az eredeti leletek soha nem törlődnek.

> Az Egészség-wiki nem orvosi eszköz, nem diagnosztizál és nem helyettesíti az orvost. Az eredeti leletek az irányadók.

## Telepítés (Claude Desktop, 3 perc)

Ehhez Claude Pro vagy Max előfizetés és a [Claude Desktop](https://claude.com/download) alkalmazás kell (Mac vagy Windows). API-kulcs nem kell.

1. Töltsd le az `egeszseg-wiki.mcpb` fájlt a [Kiadások](../../releases) oldalról.
2. Kattints rá duplán (vagy húzd be a Claude Desktop ablakába), és nyomd meg a **Telepítés** gombot.
3. Hagyd az alapértelmezett mappát (`Dokumentumok/Egeszseg-wiki`), vagy válassz másikat.
4. Az Egészségablakból töltsd le a leleteidet PDF-ként, és másold őket a mappa `Bedobo` almappájába.
5. A Claude-ban írd be: **„Töltsd be az új leleteimet, és építsd fel az egészség-wikimet.”**

A beépített munkafolyamatok a Claude „+” menüjében is elérhetők: *Első lépések*, *Wiki építése a leletekből*, *Wiki karbantartása*, *Összefoglaló orvosi vizitre*, *Életmód-javaslatok*.

## Felhős változat (Claude web és mobil, adatok a saját Google Drive-odban)

A felhős változat távoli MCP szerverként fut a Google Cloud Runon. A leleteket és a wikit a **saját Google Drive-od „Egészség-wiki” mappájában** tárolja, a szerver maga nem őriz adatot. A Claude-ba egyéni connectorként kötöd be, így a mobilappból is működik, a leleteket pedig egy egyszerű feltöltő oldalon, telefonról is feltöltheted. Telepítés a saját Google Cloud projektedbe: [docs/FELHO.md](docs/FELHO.md).

## Hogyan működik

```
Dokumentumok/Egeszseg-wiki/
  Bedobo/        ide másolod az új leleteket (betöltés után a betoltve/ alá kerülnek)
  sources/       az eredeti fájlok, változatlanul
  wiki/          a wikioldalak Markdownban (Obsidianban is megnyithatók)
    WIKI.md      a wiki szabályai, te is szerkesztheted
    index.md     tartalomjegyzék (generált)
    log.md       változásnapló (generált)
  exports/       nyomtatható összefoglalók
  .healthwiki/   nyilvántartás, kinyert szöveg, korábbi verziók
```

Az app egy helyi MCP szerver: a Claude Desktop indítja, és a Claude ezen keresztül olvassa a leleteket és írja a wikit. A szerver kikényszeríti a szabályokat: forrás nélküli állítás nem menthető, létező oldalt csak a jelenlegi verzió ismeretében lehet felülírni, minden írás verziót kap és visszavonható.

Adatvédelem: az Egészség-wikinek nincs szervere. Amit a beszélgetésben a Claude elolvas, azt az Anthropic a te Claude-fiókod beállításai szerint kezeli.

## Fejlesztés

```bash
npm install
npm test            # tesztek
npm run typecheck
npm run pack        # egeszseg-wiki.mcpb összeállítása
```

Kipróbálás más MCP-kliensben: `HEALTHWIKI_DIR=/út/a/mappához node dist/index.mjs` (stdio).

Felépítés: `src/storage.ts` (helyi mappa / memória tároló), `src/drive-storage.ts` (Google Drive tároló), `src/vault.ts` (nyilvántartás, verziók), `src/sources.ts` (betöltés, szövegkinyerés), `src/wiki.ts` (írás forráskényszerrel, index, keresés, lint, visszavonás, export), `src/server.ts` (MCP eszközök és promptok), `src/templates.ts` (wiki-szabályok és skillek), `src/remote/` (felhős szerver: OAuth, feltöltő oldal).

## Ütemterv

- **MVP (0.1):** Claude Desktop bővítmény, betöltés, wiki-építés, karbantartás, visszavonás, orvosi összefoglaló, export.
- **v1:** helyi wiki-néző böngészőben, szkennelt oldalak képként, laikus telepítési útmutató, aláírt kiadás.
- **v2:** önálló asztali app (Tauri 2) saját csettel: API-kulcs, OpenRouter, helyi modell; Gmail-import, PubMed, OGYÉI gyógyszer-adatbázis.
- **v3:** mobil, orvosi hozzáférés csak olvasási joggal.

## Licenc

MIT
