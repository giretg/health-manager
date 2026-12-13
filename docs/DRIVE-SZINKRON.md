# Wiki a Google Drive-on: feldolgozás a gépen, olvasás mobilon

Ebben a beállításban nincs szerver és nincs külön bejelentkezés. A desktop bővítmény ugyanúgy dolgozik, mint eddig, csak a wiki mappája egy olyan mappa, amelyet a **Google Drive asztali alkalmazás** szinkronizál. Így:

- **a gépen** minden írás az Egészség-wiki programján megy át, tehát minden szabály érvényes: forrás nélküli oldal nem menthető, minden változás verziót kap és visszavonható, ugyanaz a lelet nem kerül be kétszer;
- **a fájlok** közben a Drive-odban vannak, vagyis biztonsági másolatod is van;
- **mobilon** a Claude a saját Google Drive connectorával olvassa a wikit, és onnan is feltölthetsz új leletet a Drive appal.

## 1. Google Drive asztali alkalmazás

1. Telepítsd a [Google Drive for desktop](https://www.google.com/drive/download/) alkalmazást, és jelentkezz be.
2. **Melyik fiók?** Egészségügyi adatokhoz a **saját, magán Google-fiókodat** használd. Céges (Workspace) fiókban a szervezet rendszergazdái hozzáférhetnek a fájlokhoz. A Drive for desktop egyszerre több fiókot is kezel.
3. Beállítások → Google Drive: a **Fájlok tükrözése** (Mirror) mód a legegyszerűbb, ekkor minden fájl a gépeden is megvan. **Streamelés** (Stream) módban kattints jobb gombbal a wiki mappájára, és válaszd az **Elérhető offline** lehetőséget ([Google súgó](https://support.google.com/drive/answer/13401938)).

## 2. A bővítmény mappájának átállítása

1. Claude Desktop → **Beállítások → Bővítmények → Egészség-wiki → Beállítás**.
2. A **Wiki mappa** legyen a Drive-on belül egy új mappa, például:
   - Mac: `~/Library/CloudStorage/GoogleDrive-<fiókod>/Saját meghajtó/Egeszseg-wiki`
     (a Finder oldalsávjában „Google Drive” néven látod),
   - Windows: `G:\Saját meghajtó\Egeszseg-wiki`.
3. Mentsd, és kérdezd meg a Claude-ot: „Mi a wiki állapota?” Az első használatkor a program létrehozza a mappaszerkezetet. Mac-en a rendszer egyszer engedélyt kérhet, hogy a Claude hozzáférjen a Google Drive mappához: engedélyezd.

**Ha már van wikid** a `Dokumentumok/Egeszseg-wiki` mappában: lépj ki a Claude Desktopból, és az egész mappát mozgasd át a Drive-ra. A rejtett `.healthwiki` almappának is mennie kell, ez magától megtörténik, ha a mappát egyben mozgatod. Utána állítsd át a bővítményt az új helyre.

## 3. Mobilon: olvasás a Claude-ban

1. A Claude-ban (claude.ai vagy mobilapp) kapcsold be a **Google Drive** connectort, ugyanazzal a Google-fiókkal.
2. Hozz létre egy **Projektet** „Egészség-wiki” néven, és másold be az alábbi instrukciót:

```
Az egészség-wikim a Google Drive-omon az "Egeszseg-wiki" mappában van.
Ebben a projektben CSAK OLVASOD, soha ne hozz létre, ne módosíts és ne törölj fájlt a mappában:
a wikit a gépemen futó Egészség-wiki program írja, ellenőrzött módon.

Kérdés esetén:
1. Először olvasd el a wiki/index.md fájlt (tartalomjegyzék), majd a wiki/overview.md-t.
2. Utána a kérdéshez tartozó oldalakat a wiki/ alatt (pl. wiki/labor/..., wiki/gyogyszerek/...).
3. Minden állításnál add meg, melyik wikioldalból és azon belül melyik leletből (forrás-azonosító, oldalszám) származik.
   Ha kell, az eredeti lelet a sources/ mappában van.
4. Ha a wikiben nincs meg a válasz, mondd meg, és ne találgass. Orvosi döntést ne hozz, javasold az orvossal való egyeztetést.
5. Ha hibát találsz a wikiben, írd le, mit kell javítani: azt a gépemen javítjuk.
```

3. **Új lelet mobilról:** a Google Drive appban töltsd fel a PDF-et az `Egeszseg-wiki/Bedobo` mappába. A következő alkalommal a gépen írd a Claude-nak: „Töltsd be az új leleteimet, és dolgozd fel őket.”

## Korlátok

- A feldolgozás (betöltés, wikiírás, javítás, visszavonás) csak a gépen, a Claude Desktopban fut, mert a szabályokat a bővítmény programja tartatja be.
- A Claude ütemezett feladatai a felhőben futnak, és a gépeden lévő bővítményt nem érik el, ezért éjszakai automatikus feldolgozás ebben a beállításban nincs.
- Mobilon ne szerkeszd a wikifájlokat kézzel. Ha mégis megtörténik, a gépen a „Wiki karbantartása” ellenőrzés jelzi a sérült oldalakat.
