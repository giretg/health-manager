---
name: feldolgozas
description: Orvosi leletek feldolgozása az EXAI Egészség asszisztens tudásbázisába, adagokban. Használd, ha új lelet érkezett, a felhasználó leletet, laboreredményt, zárójelentést tölt fel vagy fotóz le, azt kéri, hogy dolgozd fel vagy olvasd el a leleteit, vagy hogy folytasd a feldolgozást. Ilyen például „megjött a laborom”, „itt a zárójelentésem”, „mit ír ez a lelet?”.
---

# Leletek feldolgozása

Előbb töltsd be az `alap` skillt és az `iras.md` leírását.

## Megállapodás a felhasználóval

Ha 10-nél több lelet vár, az első adag előtt mondd el egyszer: a feldolgozás a Claude-előfizetése keretét használja, ezért sok lelet több részletben készül el, és bármikor abbahagyható. Kérdezd meg, most menjen-e, ameddig a keret engedi, vagy csak egy adag. Utána ne kérdezz rá újra minden leletnél.

## Egy adag

1. Ha a felhasználó a csetbe töltötte fel a leletet, előbb tedd a fájlt a tudásbázis `Bedobo` mappájába. `status`, majd `import` (útvonal nélkül), ha a `Bedobo` mappában vár valami. Ha a válaszban van `skipped`, mondd el, melyik fájl miért nem tölthető be; ezek a `Bedobo/nem-olvashato` mappába kerülnek, és nem akadályozzák a folytatást.
2. Olvasd el a `page WIKI.md`, `page index.md` oldalakat, és ha létezik, az `overview.md`-t.
3. `queue --limit 10`. Ebben a sorrendben haladj: elöl vannak a félbehagyottak, a legfrissebb zárójelentések és laborok.
4. Forrásonként, egyesével:
   - `read <id>`, és amíg van `nextPage`, olvasd tovább. Részben olvasott forrást ne zárj le.
   - Szkennelt oldalnál az eredeti fájlt nyisd meg képként vagy PDF-ként. Ha így sem olvasható, ⚠️ és kérdés a végén.
   - Az első leletnél ellenőrizd, hogy a felhasználóé-e. Később csak eltérésnél szólj.
   - Egyetlen `write` hívással írd meg a forrásoldalt és frissítsd az érintett `labs/`, `conditions/`, `medications/`, `providers/` oldalakat és a `timeline.md`-t, `sourceId` és `final: true` megadásával. Csak ezután jöhet a következő lelet.
5. 5–10 leletenként és az adag végén frissítsd az `overview.md`-t.

Ha a felhasználó azt kérte, hogy menj végig, akkor az adag végén kérdés nélkül kezdd a következőt, amíg van lelet és keret. Ne állj meg néhány lelet után „folytassam?” kérdéssel. Ha fogy a hely a beszélgetésben, fejezd be a megkezdett leletet, és mondd meg, hogy egy új beszélgetésben elég annyit írnia: „Folytasd a leleteim feldolgozását.” Minden állapot el van mentve.

## Az adag végén

Röviden: mennyi készült el, mennyi van hátra, mi a két-három legfontosabb dolog, ami kiderült, és van-e kérdésed. Ha egy érték sürgős orvosi figyelmet igényel, az álljon legelöl.

A wiki nézegető már az első lelettől magától készül és frissül. Az adag végén, akkor is, ha maradt még lelet, végezd el, ami a `viewer` mező `todo` részében áll (`nezegeto` skill). Ha elfogyott a várakozó lelet, mondd meg a felhasználónak, hol nézheti meg.

Ha a `status` szerint már az interjú következik, ajánld fel (`interju` skill) akkor is, ha maradt még lelet: a többi közben vagy utána is elkészülhet.
