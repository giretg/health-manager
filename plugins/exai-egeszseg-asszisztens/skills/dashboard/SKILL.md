---
name: dashboard
description: Áttekintő egészség-dashboard készítése vagy frissítése (laborértékek trendje, gyógyszerek, teendők) az EXAI Egészség asszisztens tudásbázisából, Claude artifactként. Használd, ha a felhasználó dashboardot, grafikont, áttekintőt kér az értékeiről vagy az állapotáról.
---

# Dashboard

Előbb töltsd be az `alap` skillt.

Ha a felhasználó nem kiemelt áttekintőt kér, hanem az egész tudásbázist szeretné böngészni, a `nezegeto` skill kell.

**Első alkalommal, mielőtt elkészíted, kérdezd meg.** Az artifact a felhasználó Claude-fiókjába kerül, tehát a benne lévő értékek már nem csak a tudásbázis mappájában lesznek meg. Alapból csak ő látja. Két lehetőség: privát artifact, vagy a gépére mentett oldal ugyanezzel a tartalommal. A választ `note` paranccsal rögzítsd, és legközelebb ne kérdezd újra.

1. Adatok: `measurements` (idősorok), `overview.md`, `medications/`, `profile/celok.md`, élő program az `analyses/` alatt. Számot csak innen vegyél, ne emlékezetből.
2. Tartalom, fontossági sorrendben:
   - Mi igényel figyelmet: tartósan vagy frissen eltérő értékek, egy mondatos magyarázattal
   - A 4–8 legfontosabb érték grafikonja időben, a referenciatartomány sávjával. Eltérő mértékegységű méréseket ne köss össze. Egyetlen mérésnél csak a szám és a dátum.
   - Mostani gyógyszerek és allergiák
   - Célok, a program haladása, esedékes kontrollok és szűrések
   - Az adatok dátuma és a mondat: „Nem orvosi dokumentum, az eredeti leletek az irányadók.”
3. Egyszerű, laikusnak érthető, telefonon is olvasható oldal legyen. Az eltérést ne csak szín jelezze. A TAJ-szám, lakcím, teljes név ne kerüljön rá.
4. Minden adat az oldalba ágyazva legyen, külső szolgáltatást ne hívjon. Privátként készítsd, és magadtól soha ne oszd meg. Ha a felhasználó megosztaná, előbb mondd el, mit lát majd, akié lesz a link.
5. Ha gépre mentett oldalt kért, az `exports/dashboard.html` fájlba írd.

Az oldal pillanatkép. Új lelet feldolgozása után ajánld fel a frissítést, és a meglévő oldalt frissítsd, ne készíts újat.
