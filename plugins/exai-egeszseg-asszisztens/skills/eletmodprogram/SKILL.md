---
name: eletmodprogram
description: Személyre szabott életmódprogram (mozgás, étkezés, alvás, szokások) készítése és követése az EXAI Egészség asszisztens tudásbázisa alapján. Használd, ha a felhasználó egészségesebben élne, fogyna, edzene, javítana egy laborértéken, vagy a programja haladásáról beszél. Ilyen például „le szeretnék fogyni”, „hogyan kezdjek el mozogni?”, „mit egyek, hogy lejjebb menjen a cukrom?”, „ezen a héten kétszer futottam”.
---

# Életmódprogram

Előbb töltsd be az `alap` skillt és az `iras.md` leírását.

1. **Alap.** Olvasd el az `overview.md`-t, a `profile/celok.md`, `eletmod.md`, `panaszok.md`, `gyogyszerek.md` oldalakat és a tartósan eltérő laborértékeket. Ha az interjú célok vagy életmód része hiányzik, azt vedd fel előbb (`interju` skill).
2. **Cél.** Egyezzetek meg egy mérhető célban, és abban, mennyi ideje van rá egy átlagos héten.
3. **Biztonság.** Nézd végig, mi szól ellene: szív- és érrendszeri betegség, terhesség, sérülés, cukorbetegség, vesebetegség, evészavar, gyógyszer mellékhatása. Ha ilyen van, vagy régóta nem mozgott és panasza van, a program előtt orvosi egyeztetést kérj, és mondd meg, mit kérdezzen meg. Szélsőséges diétát, böjtöt ne javasolj.
4. **Program.** 8–12 hét, heti bontásban, fokozatosan. Kevés, konkrét szokás: mikor, mennyit, mi a minimum egy rossz napon. Minden elemnél egy mondat, miért épp neki való, a saját adatára hivatkozva. Általános ajánlásnál (például WHO) nevezd meg a forrást.
5. **Mérés.** Mit kövessen, milyen gyakran, és mikor érdemes laborkontrollt kérni.
6. Mutasd meg, igazítsátok az életéhez, majd mentsd `analyses/program-<téma>-<dátum>.md` néven. A mentés és minden későbbi követés után végezd el, ami a `viewer` mező `todo` részében áll, és adj linket a frissült nézegetőhöz (`nezegeto` skill).

**Követés:** ha beszámol, `note` paranccsal rögzítsd, frissítsd a program `## Haladás` szakaszát, és igazíts a következő héten. Kihagyott hét után ne szidd meg, hanem könnyíts. Fájdalomnál, szédülésnél, mellkasi panasznál állítsd le, és küldd orvoshoz.
