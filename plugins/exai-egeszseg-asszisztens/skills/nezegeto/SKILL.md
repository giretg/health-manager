---
name: nezegeto
description: Az EXAI Egészség asszisztens tudásbázisának böngészhető wiki nézegetője (kereshető oldal az összes lelettel, laborértékkel, trenddel, diagnózissal, forrással), Claude artifactként is. Használd kérés nélkül is, ha a motor válaszában a viewer mezőnek todo része van, és akkor, ha a felhasználó látni, böngészni, megnyitni szeretné a tudásbázisát.
---

# Wiki nézegető

Előbb töltsd be az `alap` skillt.

A nézegetőt a motor készíti a beépített sablonból, magától: a `status`, `write`, `move` és `revert` parancs után mindig friss. Külön parancs (`viewer`) csak akkor kell, ha a `viewer` mezőben hiba áll, vagy a felhasználó újra szeretné készíttetni. A kezdőlapja testtérkép: a szervekre koppintva nyílnak az oda tartozó értékek, diagnózisok és gyógyszerek. A besorolás az oldalak címéből készül és tájékoztató, ezért orvosilag ne hivatkozz rá. Bal oldalt a menü a tudásbázis tényleges mappáit követi, bármilyen mélyen. Kész, egységes kinézete van, telefonon is olvasható, és nem tölt be semmit kívülről. Az oldalt ne írd meg és ne alakítsd át magad, így az adat biztosan ugyanaz, mint a tudásbázisban.

A motor válaszaiban a `viewer` mező mondja meg az állapotot: `file` a saját példány (`wiki-nezegeto.html`, közvetlenül a tudásbázis mappájában), `link` ugyanennek a megnyitható címe, `updated`, ha most frissült, `artifactFile` a feltöltésre szánt, `url` a már meglévő artifact címe, `todo` a te teendőd.

## Link a megnyitáshoz

Amikor a nézegető elkészült vagy frissült, és amikor a felhasználó kéri, a válaszod végén mindig adj hozzá linket, egy rövid sorban, például: „Frissült a wikid: [Wiki nézegető megnyitása](...)”. Egy munka végén egyszer, ne minden mentés után.

- **Ha van artifact:** előbb frissítsd, utána az `url` legyen a link. Ez telefonon is megnyílik.
- **Ha nincs:** a `link` értéke. A helyi fájlra mutató link nem minden felületen kattintható, ezért írd mellé, hol a fájl: a mappa neve és `wiki-nezegeto.html`, duplán kattintva nyílik. Ha az eszközeid leírása más formát ad meg a helyi fájlok linkjéhez, azt használd.
- **Csatolt mappánál** a motor a saját környezetének útvonalát adja vissza (például `.../mnt/<mappa>/`). Ezt cseréld a mappa valódi útvonalára a felhasználó gépén, a szóközt és az ékezetet a linkben kódolva (`%20`). Ha a valódi útvonalat nem tudod, ne adj hibás linket, csak a helyét írd le.
- A fájlt ne töltsd fel a csetbe csak azért, hogy kattintható legyen: a teljes kórtörténet van benne, ehhez ugyanaz az igen kell, mint az artifacthoz.

## Az első alkalom

Akkor jön el, amikor a `todo` szerint a nézegető új a felhasználónak. Ez egy most elkészült tudásbázisnál és egy régebbi, a plugin frissítése előtt készültnél is így van.

1. Mondd el, hogy elkészült, adj hozzá linket, és mondd el, hogy ezután magától frissül. Ehhez nem kell engedély, a fájl a tudásbázis mappájában marad, és az eredeti leletek is megnyithatók belőle.
2. Kérdezd meg egyszer: szeretné-e a Claude-ban is, privát artifactként, hogy telefonról is elérje? Mondd el, hogy ilyenkor a teljes tudásbázis tartalma a Claude-fiókjába kerül, alapból csak ő látja, és ott is magától frissíted majd. Amíg nem mondott igent, ne töltsd fel. Rögtön a kérdés után: `viewer-settings`, `{"asked": true}`, így máskor nem kérdezed újra.
3. A válasz után `viewer-settings`:
   - nem: `{"artifact": false}`
   - igen: `{"artifact": true, "hide": ["Minta Béla", "Minta Béláné", "1111 Budapest, Minta utca 1."]}`. A `hide` listába a neve kerüljön minden alakban, ahogy a leleteken és az oldalakon szerepel, és a lakcíme. A TAJ-számot és a fájlneveket a motor magától kihagyja. A válaszban ott a feltöltendő `artifactFile`.

## Artifact elkészítése és frissítése

Az első igen a későbbi frissítésekre is szól, ezért azokhoz ne kérdezz újra. A munka végén, egyszer:

1. Keress rá az `artifactFile` fájlban a felhasználó nevére és azokra a nevekre, amelyek az új leletekben szerepeltek. Ha maradt benne, bővítsd a `hide` listát (`viewer-settings`, a teljes listával), a fájl ezzel újra elkészül.
2. Tedd közzé változtatás nélkül, privát artifactként, „Egészség-wiki” címmel. Ha a fájl a felhasználó gépén van, előbb hozd át a munkamenetedbe. Ha már van `url`, azt az artifactot frissítsd, ne készíts újat, így a link ugyanaz marad.
3. Utána azonnal mentsd a címét, frissítéskor is: `viewer-settings`, `{"url": "https://..."}`. A motor ebből tudja, hogy a feltöltött oldal friss; a `todo` ekkor eltűnik.
4. Írd meg egy fél mondatban, hogy frissült, és add meg a linkjét. Ha nem sikerült, mondd meg; a `todo` megmarad, és legközelebb pótolod.

Ha nincs artifact készítésére alkalmas eszközöd, a saját példány elég, ne kérdezz rá és ne ígérj mást.

Magadtól soha ne oszd meg. Ha a felhasználó megosztaná, előbb mondd el, hogy a link birtokosa a teljes kórtörténetét látja, és hogy orvosnak az `orvosi-felkeszito` skill rövid összefoglalója többnyire jobb. Az oldal a legutóbbi munka állapotát mutatja: két beszélgetés között nem változik.
