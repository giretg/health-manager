---
name: karbantartas
description: Az EXAI Egészség asszisztens tudásbázisának ellenőrzése, javítása és átrendezése. Használd, ha a felhasználó hibát talál a róla tárolt adatokban, vissza szeretne vonni egy változást, ellenőrzést vagy áttekinthetőbb, almappákba rendezett szerkezetet kér, vagy nagyobb feldolgozás után.
---

# Karbantartás

Előbb töltsd be az `alap` skillt és az `iras.md` leírását.

**Hibát jelzett a felhasználó:** nézd meg az eredeti leletet. Ha az olvasat volt rossz, javítsd az oldalt, vagy `reprocess <forrás-id> --reason "..."`. Ha ő tud mást, `note`, majd `write`. Rossz változás visszavonása: `changes`, majd `revert <sorszám> --reason "..."`. Mondd meg, mi volt, és mi lett belőle.

**Teljes ellenőrzés:**

1. `lint`, és nézd végig a teljes jelentést.
2. Javítsd, ami egyértelmű: hibás hivatkozás, rendezetlen labortábla, hiányzó dátum, kétszer szereplő paraméter vagy gyógyszer.
3. Ellentmondásnál és ⚠️ jelölésnél ne dönts a felhasználó helyett, kérdezd meg, egyszerre egyet.
4. Futtasd újra a `lint` parancsot, és foglald össze két-három mondatban, mi javult és mi maradt nyitva.

**Átrendezés almappákba:** ha a felhasználó kéri, vagy egy mappában nagyjából 15-nél több oldal gyűlt össze, és témák szerint szétválnak.

1. Nézd át az `index.md`-t, és készíts tervet: mely témák kapnak almappát, és mi kerül bele. Leletekhez (`sources/`) ne nyúlj, azokat a nézegető évek szerint csoportosítja.
2. Mutasd meg a felhasználónak egyszerű szavakkal („a vérzsírok külön csoportba kerülnének”), és várd meg az igenét. Ha ő maga kérte pontosan ezt, nem kell újra kérdezni.
3. `move`, egy témát egy hívással. Utána `write`: minden új almappának főoldal, vele egyező néven.
4. `lint`: ne maradjon hibás hivatkozás vagy főoldal nélküli mappa. 
Ha nem tetszik neki, `changes`, majd oldalanként `revert`.

**Mindhárom után:** a wiki nézegető a javításokkal magától frissült. Végezd el, ami a `viewer` mező `todo` részében áll, és adj linket hozzá (`nezegeto` skill).
