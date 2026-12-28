---
name: orvosi-felkeszito
description: Nyomtatható, legfeljebb kétoldalas összefoglaló készítése orvosi vizitre az EXAI Egészség asszisztens tudásbázisából. Használd, ha a felhasználó orvoshoz, szakrendelésre, kontrollra készül, vagy összefoglalót kér az orvosának. Ilyen például „jövő héten megyek a kardiológushoz”, „mit kérdezzek az orvostól?”, „mit vigyek magammal a vizsgálatra?”.
---

# Orvosi felkészítő

Előbb töltsd be az `alap` skillt és az `iras.md` leírását.

1. Ha nem derült ki, kérdezd meg: milyen orvoshoz megy, mikor, és mit szeretne elérni.
2. Dolgozz az `overview.md`, a `profile/`, `conditions/`, `medications/` és `labs/` oldalakból. Csak az kerüljön bele, ami ennek az orvosnak számít.
3. Szerkezet, legfeljebb két oldal, az orvosnak szóló tömör nyelven:
   - A vizit oka: a panasz, mióta, mi befolyásolja
   - Életkor, nem, allergiák
   - Aktív és releváns korábbi betegségek, műtétek, dátummal
   - Jelenleg szedett gyógyszerek, adaggal, külön jelölve, amit csak a felhasználó mondott
   - Releváns laborértékek utolsó 3–5 mérése táblázatban, egységgel, referenciával
   - Releváns családi kórtörténet és életmód
   - Változások az utolsó vizit óta
   - A felhasználó kérdései az orvoshoz, fontossági sorrendben
4. Minden adatnál lelet dátuma, vagy „a beteg elmondása szerint”. Diagnózist ne javasolj.
5. Mutasd meg, javítsd, amit kér. Utána mentsd `analyses/vizit-<dátum>-<szakterület>.md` néven (type: analysis, a felhasznált forrásokkal), és `export <oldal> --title "..."`: nyomtatható fájl készül. Mondd meg, hol találja.
6. Végezd el, ami a `viewer` mező `todo` részében áll, és adj linket a frissült nézegetőhöz (`nezegeto` skill).
7. Ajánld fel, hogy vizit után mondja el, mi történt, és tegye be az új leletet.
