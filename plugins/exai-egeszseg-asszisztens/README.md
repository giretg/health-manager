# EXAI Egészség asszisztens

Saját egészségügyi asszisztens, aki ismeri a teljes kórtörténetedet. Elolvassa az orvosi leleteidet, kikérdez, ahogy egy háziorvos tenné, és onnantól bármit kérdezhetsz tőle. Felkészít az orvosi vizitre, követi az értékeidet, és rád szabott életmódprogramot állít össze. A tudásbázist egy kereshető wiki nézegetőben te is végignézheted: ez magától elkészül, és minden új információval frissül. A tudásbázis mappájában `wiki-nezegeto.html` néven találod, és az asszisztens minden frissítés után linket ad hozzá.

## Telepítés

A Claude-ban: Customize → Plugins → Add → Add marketplace, majd `giretg/health-manager`. Claude Code-ban:

```
/plugin install exai-egeszseg-asszisztens --marketplace giretg/health-manager
```

## Használat

Írd be a Claude-ba: **„Szeretném elindítani az egészségügyi asszisztensemet.”** Lépésről lépésre végigvezet a leletek letöltésén, a feldolgozáson és egy negyedórás beszélgetésen.

**Hogy egészségügyi kérdésnél mindig az asszisztens válaszoljon:** a Claude-ban kattints bal alul a monogramodra, majd a Settings → Your Claude → Instructions mezőbe másold be ezt. Az asszisztens induláskor maga is felajánlja.

> Ha az egészségemről, tünetemről, leletemről, laborértékemről, gyógyszeremről vagy életmódomról van szó, mindig az EXAI Egészség asszisztens plugint használd, és a válasz előtt nézd meg a tudásbázisomat, akkor is, ha nem kérem külön.

## Adatkezelés

A plugin készítőinek nincs szervere, és nem kapnak meg semmilyen adatot. A leleteid és a tudásbázis egy mappában vannak a gépeden vagy a saját Google Drive-odon. A mellékelt program nem használ hálózatot. Amit a Claude a munka során elolvas, azt az Anthropic a saját Claude-előfizetésed feltételei szerint kezeli. Ha dashboardot vagy wiki nézegetőt kérsz artifactként, az a Claude-fiókodba kerül, alapból csak te látod.

Nem orvosi eszköz, nem állít fel diagnózist, és nem helyettesíti az orvost. Az eredeti leletek az irányadók.
