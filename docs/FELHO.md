# Felhős változat: Google Cloud Run + a saját Google Drive-od

A felhős Egészség-wiki egy távoli MCP szerver. A Claude webes és mobilos felületéről is használható, és a leleteidet, illetve a wikit a **saját Google Drive-od „Egészség-wiki” mappájában** tárolja. A szerver nem őriz adatot: se leletet, se jelszót, se tokent.

Ez az útmutató a **saját telepítést** írja le a saját Google Cloud projektedbe. Kb. 20 perc, egyszer kell megcsinálni. Személyes használatnál a költség várhatóan havi 0–1 dollár (a Cloud Run ingyenes keretén belül).

## 1. Google Cloud projekt

1. Nyisd meg a [Google Cloud Console](https://console.cloud.google.com/)-t, és hozz létre egy új projektet (pl. `egeszseg-wiki`). A számlázást be kell kapcsolni, de az ingyenes keret bőven elég.
2. Telepítsd a [gcloud parancssort](https://cloud.google.com/sdk/docs/install), és jelentkezz be: `gcloud auth login`.

## 2. OAuth beleegyező képernyő és kliens

1. **APIs & Services → OAuth consent screen** (Google Auth Platform):
   - User type: **External**.
   - Alkalmazás neve: `Egészség-wiki`, támogatási e-mail: a sajátod.
   - Scopes: `openid`, `email`, és `.../auth/drive.file` (*a saját maga által létrehozott és a kiválasztott fájlok*). **Ne** add hozzá a teljes Drive-hozzáférést.
   - **Publishing status: In production.** Csak nem érzékeny jogosultságot kérünk, ezért ehhez nem kell Google-ellenőrzés; márka-ellenőrzés nélkül a beleegyező képernyőn nem jelenik meg az app neve és logója, de működik. „Testing” állapotban a Google 7 naponta kijelentkeztetne ([Google](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)).
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Típus: **Web application**.
   - Authorized redirect URI: egyelőre hagyd üresen; a telepítés után a szkript kiírja (`https://…run.app/oauth/google/callback`).
   - Jegyezd fel a **Client ID**-t és a **Client secret**-et.
3. (Opcionális, a „Kiválasztás a Drive-ból” gombhoz) **Credentials → Create credentials → API key**. Korlátozd a **Google Picker API**-ra és a szervered címére.

## 3. Telepítés

A repó gyökerében:

```bash
PROJECT_ID=egeszseg-wiki \
GOOGLE_CLIENT_ID=123-abc.apps.googleusercontent.com \
GOOGLE_CLIENT_SECRET=GOCSPX-... \
ALLOWED_EMAILS=te@gmail.com,csaladtag@gmail.com \
GOOGLE_API_KEY=AIza...   # opcionális
./scripts/deploy-cloudrun.sh
```

A szkript bekapcsolja a szükséges API-kat, a titkokat a Secret Managerbe teszi, és a végén kiírja:

- a **szerver címét** (`https://egeszseg-wiki-….run.app`),
- az **átirányítási címet**: ezt add hozzá a 2. lépés OAuth kliensének „Authorized redirect URIs” listájához,
- a **Claude connector címét** (`…/mcp`).

Az `ALLOWED_EMAILS` határozza meg, ki léphet be. Mivel a szerver a te projektedben fut, ne engedj be idegeneket.

## 4. Bekötés a Claude-ba

1. Claude (web): **Beállítások → Connectors → Egyéni connector hozzáadása**, és add meg a `…/mcp` címet.
2. Kattints a **Csatlakozás** gombra, és jelentkezz be a Google-fiókoddal. Engedélyezd a Drive-hozzáférést.
3. A connector ezután a Claude mobilappjában is elérhető.

## 5. Leletek feltöltése

Nyisd meg a szerver címét (`https://…run.app`), és válaszd a **Leletek feltöltése** lehetőséget. Telefonról is működik: az Egészségablakból letöltött PDF-eket vagy a leletekről készült fényképeket kiválasztod, és feltöltöd. A fájlok a Drive-od `Egészség-wiki` mappájába kerülnek. Ha a fájlok már a Drive-odban vannak, a „Kiválasztás a Drive-ból” gombbal választhatod ki őket.

Utána írd a Claude-nak: **„Dolgozd fel az új leleteimet, és építsd fel az egészség-wikimet.”**

## Miért kell a feltöltő oldal?

A szerver csak a legszűkebb Drive-jogosultságot (`drive.file`) kéri. Ezzel kizárólag a saját maga által létrehozott és a te általad kiválasztott fájlokat látja, a Drive-od többi részét nem. Ezért a Drive webes felületén kézzel a mappába húzott fájlt nem látja, azt a feltöltő oldalon kell feltölteni vagy kiválasztani. A teljes Drive-hozzáféréshez a Google fizetős biztonsági auditot kérne.

## Adatvédelem röviden

- A leletek és a wiki a te Drive-odban vannak. A szerver csak egy kérés idejére, a memóriában látja őket.
- A Google-hozzáférést a szerver titkosítva (AES-256-GCM) a Claude-nak kiadott tokenbe csomagolja. Adatbázis nincs.
- A naplóba csak a kérés módja, útvonala, állapota és időtartama kerül.
- A hozzáférést bármikor visszavonhatod: [Google-fiók → Biztonság → Harmadik féltől származó hozzáférés](https://myaccount.google.com/connections).
- A Claude azt látja, amit a beszélgetésben elolvas; ezt az Anthropic a Claude-fiókod beállításai szerint kezeli.

## Miért csak egy példány?

A szerver egy felhasználó kéréseit sorban hajtja végre (így két párhuzamos feltöltés vagy wiki-írás nem írja felül egymást a Drive-on), és az engedélykódok egyszeri felhasználását is a memóriában tartja. Mindkettő egy példányon belül érvényes, ezért a telepítő szkript `--max-instances 1` beállítással dolgozik. Egy család kiszolgálásához ez bőven elég; nagyobb, sokfelhasználós üzemhez közös zár (például Firestore) kellene.

## Helyi futtatás fejlesztéshez

```bash
npm run build:cloud
PUBLIC_URL=http://localhost:8080 TOKEN_KEY=$(openssl rand -base64 32) \
GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... ALLOWED_EMAILS=te@gmail.com \
npm run start:cloud
```

(A Google OAuth kliensnél ehhez a `http://localhost:8080/oauth/google/callback` átirányítási címet is fel kell venni.)
