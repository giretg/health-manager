---
name: nezegeto
description: Böngészhető wiki nézegető készítése vagy frissítése az EXAI Egészség asszisztens tudásbázisából (kereshető oldal az összes lelettel, laborértékkel, diagnózissal, forrásokkal), Claude artifactként is. Használd, ha a wiki elkészült vagy bővült, vagy a felhasználó látni, böngészni, megnyitni szeretné a tudásbázisát.
---

# Wiki nézegető

Előbb töltsd be az `alap` skillt.

A nézegetőt a motor készíti a beépített sablonból: `viewer`. A kezdőlapja testtérkép: a szervekre koppintva nyílnak az oda tartozó értékek, diagnózisok és gyógyszerek. A besorolás az oldalak címéből készül és tájékoztató, ezért orvosilag ne hivatkozz rá. Bal oldalt a menü a tudásbázis tényleges mappáit követi, bármilyen mélyen. Kész, egységes kinézete van, telefonon is olvasható, és nem tölt be semmit kívülről. Az oldalt ne írd meg és ne alakítsd át magad, így az adat biztosan ugyanaz, mint a tudásbázisban.

## Mikor

- Amikor elfogyott a feldolgozásra váró lelet, vagy lezárult az interjú: kérés nélkül készítsd el.
- Később, ha a `status` szerint a nézegető nem friss (`viewer.upToDate: false`), a munka végén frissítsd. Leletenként ne.

## Menete

1. Futtasd: `viewer`. A saját példány az `exports/wiki-nezegeto.html`, ez a tudásbázis mappájában marad, ezért nem kell hozzá engedély. Itt az eredeti leletek is megnyithatók. Mondd meg, hol van, és hogy duplán kattintva nyílik.
2. Ha a válaszban az `artifact` értéke „még nem kérdeztük meg”, kérdezd meg egyszer: szeretné-e a Claude-ban is, privát artifactként, hogy telefonról is elérje? Mondd el, hogy ilyenkor a teljes tudásbázis tartalma a Claude-fiókjába kerül, és alapból csak ő látja.
3. A választ rögzítsd a `viewer-settings` paranccsal:
   - nem: `{"artifact": false}`
   - igen: `{"artifact": true, "hide": ["Minta Béla", "Minta Béláné", "1111 Budapest, Minta utca 1."]}`. A `hide` listába a neve kerüljön minden alakban, ahogy a leleteken és az oldalakon szerepel, és a lakcíme. A TAJ-számot és a fájlneveket a motor magától kihagyja.
4. Igen után futtasd újra: `viewer`. A válasz `artifact.link` fájlját tedd közzé változtatás nélkül, privát artifactként, „Egészség-wiki” címmel. Ha a fájl a felhasználó gépén van, előbb hozd át a munkamenetedbe. Előtte keress rá a fájlban a nevére; ha maradt benne, bővítsd a `hide` listát, és készítsd újra.
5. Az artifact címét mentsd: `viewer-settings`, `{"url": "https://..."}`. Frissítéskor ezt az artifactot frissítsd, ne készíts újat, így a link ugyanaz marad.

Ha nincs artifact készítésére alkalmas eszközöd, a saját példány elég, ne ígérj mást.

Magadtól soha ne oszd meg. Ha a felhasználó megosztaná, előbb mondd el, hogy a link birtokosa a teljes kórtörténetét látja, és hogy orvosnak az `orvosi-felkeszito` skill rövid összefoglalója többnyire jobb. Az oldal pillanatkép, magától nem frissül.
