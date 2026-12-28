# Írás a tudásbázisba

## A `write` parancs

```bash
node motor.mjs --dir "<tudásbázis>" write <<'JSON'
{
  "logEntry": "Labor 2024-03-01 feldolgozva",
  "sourceId": "src-0123456789",
  "final": true,
  "pages": [
    {
      "path": "labs/hba1c.md", "type": "lab", "title": "HbA1c (hosszútávú vércukor)",
      "summary": "6,1 % 2024-03-01, a referencia felett",
      "sources": [{ "id": "src-0123456789", "page": 1 }],
      "body": "## Mérések\n\n| dátum | érték | egység | ref. tartomány | jelzés (H/L) | forrás |\n|---|---|---|---|---|---|\n| 2024-03-01 | 6,1 | % | 4,0-5,6 | H | [[sources/2024-03-01-szent-janos-labor.md]] |"
    }
  ]
}
JSON
```

- Minden oldalnak kell forrás, kivéve az `overview.md`-t. Hiba esetén semmi sem íródik ki: javítsd, és küldd újra.
- `sourceId` és `final: true` a forrás utolsó írásánál. Ettől lesz a forrás feldolgozott.
- Meglévő oldal teljes átírásához kell a jelenlegi verziója: `"baseVersion": 3` (a `page` parancs mutatja).
- Kisebb módosítás: `"mode": "appendToSection"` vagy `"replaceSection"` (`section`, `content`), illetve `"replaceText"` (`find`, `replace`). Ilyenkor a type, title és body nem kell.

## Oldalak

| Útvonal | type | Tartalom |
|---|---|---|
| `sources/<dátum>-<intézmény>-<típus>.md` | source | Egy lelet egy oldal, kötelező `source_date` (ÉÉÉÉ-HH-NN vagy `unknown`) |
| `labs/<paraméter>.md` | lab | Egy laborérték időrendi táblázata, a fenti oszlopokkal |
| `conditions/<diagnózis>.md` | condition | Első megjelenés, kezelés, kapcsolódó leletek, mostani állapot |
| `medications/<gyógyszer>.md` | medication | Felírás ideje, orvosa, adag, ok, szedi-e most |
| `providers/<név>.md` | provider | Orvosok, intézmények |
| `profile/<témakör>.md` | profile | Amit az interjúban mondott magáról |
| `analyses/<téma>.md` | analysis | Orvosi felkészítők, életmódprogramok, megőrzött válaszok |
| `timeline.md` | timeline | Leletenként egy sor, évek szerint |
| `overview.md` | overview | Aktív diagnózisok, tartós eltérések, gyógyszerek, allergiák, célok |

**Összetettebb szerkezet.** A fenti mappák az alap, nem a határ. Ha egy téma kinövi az egy oldalt (például egy gondozott betegség étrenddel, naplóval, szűrésekkel), bontsd almappába, akármilyen mélyen: `conditions/prediabetesz.md` a téma főoldala, `conditions/prediabetesz/etrend.md` a részlete. Sok labor is csoportosítható: `labs/verzsirok/ldl.md`. Ami egyik mappába sem illik, annak nyithatsz újat (`oltasok/`, `sport/`). Szabályok:
- Minden almappának legyen főoldala, vele egyező néven (`labs/verzsirok.md`): ennek a címe jelenik meg a menüben.
- Laborérték mindig a `labs/`, lelet mindig a `sources/` alatt legyen, mert a grafikonok és a feldolgozás ezeket keresi.
- Meglévő oldalt a `move` paranccsal tegyél át, ne másolással: a rá mutató hivatkozásokat is átírja, és visszavonható (`revert`). Bemenete: `{"moves": [{"from": "labs/ldl.md", "to": "labs/verzsirok/ldl.md"}], "logEntry": "Vérzsírok egy mappába"}`. Az áttekintés, az idővonal és a `profile/` a helyén marad.
- Öt-hat oldalig maradjon lapos. Meglévő tudásbázis átrendezése: `karbantartas` skill.

Útvonal: kisbetűs ékezet nélküli betű, szám, kötőjel. Hivatkozás másik oldalra: `[[labs/hba1c.md]]`. Az `index.md` és a `log.md` magától készül.

## Pontosság

- Az értéket, mértékegységet és referenciatartományt betűre pontosan vedd át. Ugyanannak a paraméternek egy oldala legyen, akkor is, ha a laborok máshogy nevezik; eltérő mértékegységet ne számolj át, hanem jelöld.
- A labortábla dátum szerint növekvő. Ha régebbi mérés kerül be, írd újra a teljes szakaszt (`replaceSection`).
- Bizonytalan olvasat vagy ellentmondás: ⚠️, és tedd fel a kérdést a felhasználónak.
- Amit a felhasználó mondott, annak a forrása feljegyzés (`note` vagy `interview-save`). Ezt régebbi lelet alapján nem írjuk felül.
