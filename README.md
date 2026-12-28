# EXAI Egészség asszisztens

**Saját egészségügyi asszisztens, aki ismeri a teljes kórtörténetedet.** Elolvassa az összes leletedet, kikérdez, ahogy egy háziorvos tenné, és onnantól bármit kérdezhetsz tőle. Felkészít az orvosi vizitre, követi az értékeidet, és rád szabott életmódprogramot állít össze.

Claude plugin, a saját Claude-előfizetéseddel működik.

> Nem orvosi eszköz, nem diagnosztizál és nem helyettesíti az orvost. Az eredeti leletek az irányadók.

## Telepítés

Kell hozzá a [Claude asztali alkalmazás](https://claude.com/download) (Mac vagy Windows) és Claude-előfizetés.

1. A Claude-ban: **Customize → Plugins → Add → Add marketplace**, és írd be: `giretg/health-manager`
2. Az **EXAI Egészség asszisztens** mellett nyomd meg az **Add** gombot.
3. Új beszélgetésben írd be: **„Szeretném elindítani az egészségügyi asszisztensemet.”**

Innen az asszisztens végigvezet: leletek letöltése az EESZT-ből, feldolgozás, negyedórás beszélgetés, utána szabad használat.

Claude Code-ban: `/plugin install exai-egeszseg-asszisztens --marketplace giretg/health-manager`

## Hol vannak az adataid

A készítőknek nincs szervere, és nem kapnak meg semmilyen adatot. A leletek és a tudásbázis egyetlen mappában vannak, te választod meg, hol:

| | A gépeden | A saját Google Drive-odon |
|---|---|---|
| Leletek feldolgozása, interjú, írás | A gépen, nyitott Claude alkalmazással | Ugyanígy |
| Kérdezés telefonról, bekapcsolt géppel | Igen, ha a gépen nyitva van a Claude | Igen |
| Kérdezés telefonról, kikapcsolt géppel | Nem | Igen, a Claude Google Drive connectorával, csak olvasva |

A mellékelt program (`motor.mjs`) nem használ hálózatot. Amit a Claude a munka során elolvas, azt az Anthropic a saját Claude-fiókod beállításai szerint kezeli. Ha artifactként kérsz dashboardot vagy wiki nézegetőt, az a Claude-fiókodba kerül, alapból csak te látod.

## Hogyan működik

- `plugins/exai-egeszseg-asszisztens/skills/`: az asszisztens tudása arról, hogyan dolgozzon (indítás, feldolgozás, interjú, kérdezés, orvosi felkészítő, életmódprogram, dashboard, wiki nézegető, karbantartás).
- `skills/alap/scripts/motor.mjs`: a tudásbázis motorja, a `src/` könyvtárból fordítva. Forrás nélküli állítást nem enged be, minden változást verzióz, és bármelyik visszavonható.
- `src/viewer.html`: a wiki nézegető sablonja (a teljes kinézet itt van, a betűk a `src/viewer-fonts.css` fájlban), a fordítás a motorba építi. A `viewer` parancs ebből készít egyetlen, önálló HTML-oldalt.

```
EXAI Egeszseg asszisztens/
  Bedobo/        ide is tehetsz új leletet
  sources/       az eredeti fájlok, változatlanul
  wiki/          a tudásbázis Markdownban, tartalomjegyzékkel és változásnaplóval
  wiki-nezegeto.html  a böngészhető wiki nézegető, duplán kattintva nyílik
  exports/       nyomtatható összefoglalók
  .healthwiki/   nyilvántartás, kinyert szöveg, korábbi verziók, az interjú állapota
```

## Fejlesztés

```bash
npm install
npm test               # tesztek
npm run typecheck
npm run build:plugin   # a motor.mjs újrafordítása; a lefordított fájl a repó része
claude plugin validate .
```

A `src/` módosítása után a `build:plugin` eredményét is commitold, a CI ellenőrzi. A verzió négy helyen szerepel (`src/version.ts`, `package.json`, `manifest.json`, `plugin.json`), a tesztek figyelik, hogy egyezzenek.

**Korábbi forma:** a repó Claude Desktop bővítményként (`npm run pack`, `.mcpb`) is lefordítható. Ugyanazt a mappát használja, de a végigvezetés és az interjú csak a pluginban van meg. Útmutató: [docs/DRIVE-SZINKRON.md](docs/DRIVE-SZINKRON.md).

## Licenc

MIT
