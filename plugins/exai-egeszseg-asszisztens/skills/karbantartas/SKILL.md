---
name: karbantartas
description: Az EXAI Egészség asszisztens tudásbázisának ellenőrzése és javítása. Használd, ha a felhasználó hibát talál a róla tárolt adatokban, vissza szeretne vonni egy változást, ellenőrzést kér, vagy nagyobb feldolgozás után.
---

# Karbantartás

Előbb töltsd be az `alap` skillt és az `iras.md` leírását.

**Hibát jelzett a felhasználó:** nézd meg az eredeti leletet. Ha az olvasat volt rossz, javítsd az oldalt, vagy `reprocess <forrás-id> --reason "..."`. Ha ő tud mást, `note`, majd `write`. Rossz változás visszavonása: `changes`, majd `revert <sorszám> --reason "..."`. Mondd meg, mi volt, és mi lett belőle.

**Teljes ellenőrzés:**

1. `lint`, és nézd végig a teljes jelentést.
2. Javítsd, ami egyértelmű: hibás hivatkozás, rendezetlen labortábla, hiányzó dátum, kétszer szereplő paraméter vagy gyógyszer.
3. Ellentmondásnál és ⚠️ jelölésnél ne dönts a felhasználó helyett, kérdezd meg, egyszerre egyet.
4. Futtasd újra a `lint` parancsot, és foglald össze két-három mondatban, mi javult és mi maradt nyitva.
5. Ha már van wiki nézegető, frissítsd (`nezegeto` skill).
