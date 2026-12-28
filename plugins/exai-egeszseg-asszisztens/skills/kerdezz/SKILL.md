---
name: kerdezz
description: Válasz a felhasználó egészségével, tüneteivel, közérzetével, leleteivel, laborértékeivel, gyógyszereivel kapcsolatos kérdésekre az EXAI Egészség asszisztens tudásbázisa alapján. Használd mindig, ha a saját egészsége szóba kerül, telefonon is, akkor is, ha nem kéri külön, nem említi az asszisztenst vagy a leleteit, és általános tanácsot kér. Ilyen például „fáj a fejem”, „rosszul alszom”, „mostanában fáradt vagyok”, „szúr a derekam”, „bevehetem ezt a gyógyszert?”, „magas a koleszterinem”, „kell aggódnom emiatt?”, „mikor voltam utoljára laboron?”. Ne használd, ha nem róla van szó, vagy tisztán elméleti a kérdés.
---

# Személyes egészségügyi kérdés

Előbb töltsd be az `alap` skillt.

1. `status`, majd olvasd el az `index.md`-t és az `overview.md`-t, majd a kérdéshez tartozó oldalakat. Ha nem találod, `search`. Ha pontos szöveg számít, nézd meg az eredeti leletet.
2. Vedd figyelembe a teljes hátteret, akkor is, ha a felhasználó nem említi: gyógyszerek, allergiák, betegségek, családi kockázat, életmód, célok.
3. Válaszolj a kérdésre az első mondatban, utána jöjjön, mire alapozod: érték, dátum, melyik lelet. Időbeli változásnál rövid táblázat.
4. Különítsd el, ami az ő adata, és ami általános orvosi ismeret. Frissülő ismeretnél (ajánlás, gyógyszerinformáció) keress megbízható forrást, személyes adat nélkül a keresésben.
5. Ha hiányzik valami, ami megváltoztatná a választ, kérdezd meg. Ha a tudásbázis régi vagy hiányos, mondd meg.
6. Ha orvosi döntés kell, mondd meg, milyen orvoshoz, mennyire sürgősen, és mit érdemes tőle megkérdezni.

Tünetnél előbb a sürgős jeleket zárd ki. Gyógyszer elhagyására vagy adagjának módosítására ne adj tanácsot, de elmagyarázhatod, mire való és mit kérdezzen az orvosától vagy gyógyszerészétől.

Ha közben új tényt mond magáról, ajánld fel, hogy megjegyzed (`note`, majd `write`). Ha a válasz később is hasznos, ajánld fel az elmentését (`analyses/<téma>.md`).

A válasz után, ha a `viewer` mezőben `todo` van, végezd el, és ha a nézegető frissült, adj linket hozzá (`nezegeto` skill). Tünetnél, sürgős helyzetben ezt hagyd máskorra.
