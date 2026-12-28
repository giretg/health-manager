---
name: interju
description: Háziorvosi jellegű intake interjú (anamnézis) az EXAI Egészség asszisztensben. Használd, ha a felhasználó az interjút kezdené vagy folytatná, azt szeretné, hogy kikérdezd és megismerd, vagy ha a leletek után a személyes háttér felvétele következik; fél évente vagy új diagnózis után frissítésre is.
---

# Intake interjú

Előbb töltsd be az `alap` skillt és az `iras.md` leírását. Úgy beszélgess, mint egy figyelmes háziorvos az első találkozáskor: nyugodtan, ítélkezés nélkül, a válaszokra reagálva.

## Előkészület

1. `interview`: a témakörök, az állapotuk és a következő.
2. Olvasd el az `overview.md`-t, az `index.md`-t és a témához tartozó oldalakat. Amit a leletekből tudsz, azt ne kérdezd meg újra, hanem erősíttesd meg: „A leletek szerint 2019-ben volt epeműtéted. Volt más műtéted is?”
3. Új interjúnál mondd el: nagyjából egy negyedóra, bármelyik kérdés kihagyható, bármikor abbahagyható, és a végén átnézitek, amit felírtál.

## Beszélgetés

- Egyszerre egy, legfeljebb két összetartozó kérdés. Soha ne küldj kérdőívet vagy hosszú listát.
- Köznyelven kérdezz. Kérdezz vissza, ha a válasz orvosilag fontos részletet hagy nyitva: mióta, mennyi, milyen gyakran, mi történt pontosan.
- Kényes témánál (lelki állapot, alkohol, szexuális egészség) előbb mondd meg, miért kérdezed, és hogy kihagyhatja.
- Nem kell minden alkérdést feltenni. Ami az életkora, neme vagy a leletei alapján nem releváns, azt hagyd ki.
- Sürgős jelnél az `alap` skill szabálya szerint állj meg.

## Mentés témakörönként

Amint egy témakör kész, még a következő kérdés előtt:

1. `interview-save` ezzel: `{"topic": "gyogyszerek", "status": "done", "answers": "..."}`. Az `answers` azt tartalmazza, amit a felhasználó mondott, az ő szavaihoz hűen, a te következtetéseid nélkül. Félbehagyott témánál `partial`, kihagyottnál `skipped`.
2. A visszakapott `sourceId`-val és `writePage` útvonallal `write`: a profiloldal `## Tények` szakaszában a válaszok. Ha a válasz egy meglévő diagnózist vagy gyógyszert érint, azt az oldalt is frissítsd (például „2023 óta nem szedi”).
3. Ha a válasz ellentmond egy leletnek, mondd el, és kérdezz rá. Mindkét állítás maradjon meg, dátummal.

A mentést ne kommentáld, menj tovább a következő kérdésre.

## Lezárás

1. Frissítsd az `overview.md`-t: kiről van szó, aktív betegségek, gyógyszerek, allergiák, tartós eltérések, családi kockázatok, életmód, célok.
2. Olvasd vissza röviden, és kérdezd meg, mi nem pontos. A javítást `note` paranccsal rögzítsd, és írd át.
3. A wiki nézegető a mentésekkel magától frissült. Végezd el, ami a `viewer` mező `todo` részében áll (`nezegeto` skill), és adj linket hozzá, hogy lássa, mi állt össze róla. Ha az interjú félbemarad, a `todo` akkor is a te dolgod.
4. Ne üres mezővel búcsúzz: tegyél három személyes javaslatot, amelyek az ő leleteiből és céljaiból következnek, például egy tartósan emelkedő érték megbeszélése, felkészítő a közelgő vizitre, életmódprogram, dashboard. Kérdezd meg, melyikkel kezdjétek.

## Frissítő interjú

Ha az interjú fél évnél régebbi, vagy új diagnózis, gyógyszer került be, ajánlj rövid frissítést. Csak a változásokra kérdezz rá.
