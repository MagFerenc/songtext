# Dal kijelző — linkek

- 🎛️ **[Karaoke kezelés — KEZDŐLAP](https://magferenc.github.io/songtext/Kezeles.html)** — innen minden elérhető: vezérlők (új lapon), új dal MIDI-ből / Chord AI-ból, akkordok, kedvencek, dal törlése, teljes mentés

- 🎛️ **[Dal vezérlő](https://magferenc.github.io/songtext/controller.html)** — itt választod ki a dalt
- 📄 **[Viewer — közös nézői kijelző](https://magferenc.github.io/songtext/viewer.html)** — ezt nyisd meg a kijelzőn / tableten; magától vált PDF és karaoke között (egy QR-kód)
- 🎤 **[Karaoke vezérlő](https://magferenc.github.io/songtext/ControllerKaraoke.html)** — karaoke dal kiválasztása és indítása (🎤 gombbal hangos keresés is: előadó, cím vagy szám bemondva; utána „fel” / „le” / „start” / „mégse” szóval a lista is vezérelhető)
- 📱 **[Karaoke kijelző](https://magferenc.github.io/songtext/viewerKaraoke.html)** — a nézők ezen látják a futó szöveget
- ⭐ **[Kedvencek rendezése](https://magferenc.github.io/songtext/KedvencekKaraoke.html)** — a karaoke kedvencek K számai, sorrendje, mentése
- ⬆️ **[Karaoke dal feltöltése](https://magferenc.github.io/songtext/KaraokeFeltoltes.html)** — MIDI behúzása → LRC + akkord + szám + lista, egy kattintással a GitHubra (a törlés és a ZIP-mentés a Kezelés lapon van)
- 🎸 **[Akkordok szerkesztése](https://magferenc.github.io/songtext/AkkordSzerkeszto.html)** — a karaoke dalok akkordjainak javítása / saját akkordok beírása, egy rész fel / le vitele; ✏️ Szöveg módban a szöveg javítása, sorok / szakaszok kihagyása (egész ütemekben) és a szöveg nélküli részek hossza; mentés a GitHubra
- 🎹 **[Chord AI karaoke](https://magferenc.github.io/songtext/ChordAIKaraoke.html)** — karaoke a Chord AI MIDI + ChordPro exportjából (YouTube-ról), a szöveg soronként halad; mentés a `Karaoke/960-ChordAI` mappába
- 🎹 **[MIDI híd](https://magferenc.github.io/songtext/MidiHid.html)** — a keyboardra (USB) dugott Android telefonon / gépen nyitva hagyva: ha bármelyik vezérlőn (iPaden is) dalt váltanak, innen küldi a ritmust
- 🛠️ **[MIDI → LRC átalakító](https://magferenc.github.io/songtext/midi2lrc.html)** — karaoke-MIDI-ből időzített dalszöveg

---

# Hogyan adj hozzá új dalt?

## 1. Töltsd fel a PDF-et

1. Menj be a `songtext` GitHub repóba.
2. Nyisd meg a `dalok` mappát.
3. Kattints **"Add file" → "Upload files"**.
4. Húzd be / válaszd ki a PDF fájlt.
5. Lent kattints **"Commit changes"**-re.

## 2. Add hozzá a `songs.js` fájlban

1. A repó főoldalán nyisd meg a `songs.js` fájlt.
2. Kattints a ceruza ikonra (jobb felül) — ez a szerkesztés.
3. A lista végére (a `];` sor elé) írj be egy új sort, ilyen formában:

   ```
   { id: 4, title: "Ide írd a dal címét", type: "pdf", url: "dalok/ide-a-fajlnev.pdf" },
   ```

   - **id**: egy szám, ami még nincs használva (mindig eggyel nagyobb, mint az előző)
   - **title**: a dal címe, amit majd mindenki lát
   - **url**: `dalok/` + a pontosan úgy, ahogy a PDF fájlt elnevezted

   Ha nem PDF-et, hanem egy weboldal-linket adsz hozzá, akkor `type: "web"`
   legyen, és az `url`-hoz a teljes linket írd be (pl. `https://...`).

4. Lent kattints **"Commit changes"**-re.

## Kész!

Fél-egy perc múlva az új dal megjelenik a vezérlő oldal legördülő listájában,
és a "Dal száma" mezőbe beírva az `id` alapján is kiválasztható.

⚠️ Figyelj a vesszőkre és a kapcsos zárójelekre — ha egy vessző vagy zárójel
hiányzik, a teljes oldal elromolhat. Legbiztosabb, ha egy meglévő sort
másolsz, és abban írod át a szöveget.

## Kategóriák (a vezérlő jobb felső sarkában)

A `categories.js` fájlban van, melyik dalszám-tartomány melyik kategória
(pl. 100–199 = Szülinap). Ugyanúgy szerkeszthető, mint a `songs.js`.

---

# Karaoke dalok

A karaoke oldalak (`ControllerKaraoke.html`, `viewerKaraoke.html`) a főkönyvtárban vannak, a normál
dalkijelzőtől függetlenül működnek. A dalszövegek **LRC** fájlok (időzített dalszöveg) a `Karaoke`
mappában, alkönyvtárakba rendezve:

```
Karaoke/
  900-Magyar/
    01-Ad Studio/
      90101-A Nap szerelmese.lrc
      90101-A Nap szerelmese.akkord.lrc
    02-Ákos/
    …
    57-Mulatós/
      58-Dupla Kávé/
```

**Számozás (5 jegyű):** `9 01 01` = főkategória (9 = Magyar) · mappa száma · dal sorszáma a mappában.
A vezérlő lenyílójában a mappák fastruktúraként látszanak, a „Dal száma” mezőbe a szám beírható.

## Új karaoke dal hozzáadása

### Egyszerűen: a „Karaoke dal feltöltése” lappal

1. Nyisd meg a **[Karaoke dal feltöltése](https://magferenc.github.io/songtext/KaraokeFeltoltes.html)** lapot.
   Első alkalommal a GitHub-kulcsot (tokent) kéri, utána a gép megjegyzi.
2. Válaszd ki a mappát (ha kell, adj meg új almappát), és húzd be a karaoke-MIDI fájlt (egyszerre egyet).
3. A lap elkészíti a szöveget és az akkordokat, és számot ad; a cím, előadó és szám átírható.
4. **⬆ Feltöltés a GitHubra** — a fájlok és a `karaoke-songs.js` új sorai egyszerre kerülnek fel.
   Pár perc múlva ott van a karaoke vezérlőben.

### Kézzel

1. Nyisd meg a **MIDI → LRC átalakítót**, húzd rá a karaoke-MIDI fájl(oka)t vagy mappát, és töltsd le a ZIP-et.
2. A repóban nyisd meg a megfelelő mappát a `Karaoke` alatt, és töltsd fel az `.lrc` (és `.akkord.lrc`)
   fájlt (**"Add file" → "Upload files"** → **"Commit changes"**). Érdemes a fájlnevet a dal számával
   kezdeni, pl. `90104-Dal címe.lrc`.
3. Nyisd meg a `karaoke-songs.js` fájlt (ceruza ikon), és a mappa többi dala után írj egy új sort:

   ```
   { id: 90104, title: "Dal címe", artist: "Ad Studio", url: "Karaoke/900-Magyar/01-Ad Studio/90104-Dal címe.lrc" },
   ```

## Használat élőben

1. A vezérlőn válaszd ki a dalt — a nézők telefonján megjelenik a cím és az első sorok.
2. A zene indulásával egyszerre nyomd meg a **▶ Start**-ot (vagy Szóköz / Enter / PageDown /
   lapozópedál). A ← → nyilak itt is az előző / következő dalt választják, mint a sima vezérlőnél. Az első sor előtt 5 másodperccel visszaszámlálás indul.
3. Ha a szöveg elcsúszik, a **± 0,25 mp** gombokkal (vagy a ↑ ↓ nyilakkal) igazíts.
4. A **Start** gomb (vagy Szóköz) futás közben **szünetet** tart, újabb nyomásra onnan **folytatja**.
5. **■ Stop** (vagy Esc / PageUp) visszaállítja a dal elejére.
6. **Tempó:** ha a szintin gyorsabbra/lassabbra állítod a dalt, a vezérlőn a **− lassabb / + gyorsabb**
   gombokkal (vagy a + / − billentyűkkel) ugyanannyi BPM-mel kell állítani; **↺** = vissza az eredetire.
   Az eredeti tempót (BPM) a MIDI → LRC átalakító írja bele az LRC-be; ha egy régi fájlban
   nincs benne, a gombok %-ban lépnek.
   A beállított tempó **dalonként magától elmentődik** (a Firebase-ben, minden vezérlőn ugyanaz):
   a dal legközelebb már ezzel a tempóval jön fel. A **↺** visszaállítja az eredetit és törli a mentést.
   A tempó mellett egy **metronóm-LED** villog ütemre (az ütem első ütése piros) — a dal
   eredeti tempójából és ütemmutatójából ([tempo:], [meter:] az LRC-ben) számol.

Ha a MIDI-t USB-n csatlakoztatott hangszer vagy lejátszó játssza, a „MIDI Start/Stop jelre”
jelölővel a vezérlő magától indul és áll le (Chrome / Edge böngészőben).

## Akkordok (csak a vezérlőn látszanak)

A karaoke vezérlő a szöveg fölött és egy nagy kijelzőn („most → következő”) mutatja az akkordokat,
a nézők kijelzőjén **nem** jelennek meg.

- Az akkordok külön fájlban vannak, a dal LRC-je mellett, ugyanazzal a névvel, csak `.akkord.lrc`
  végződéssel (pl. `Dal.lrc` mellett `Dal.akkord.lrc`). A vezérlő magától megtalálja, a
  `karaoke-songs.js`-be nem kell beírni.
- A **MIDI → LRC átalakító** ezt is elkészíti: ha a MIDI-ben vannak akkordok (Yamaha XF fájlok),
  azokat veszi ki („✔ a fájlból”), ha nincsenek, a MIDI hangjaiból becsüli („≈ becsült”).
  Alapból **egyszerű akkordokat** ír (dúr, moll, 7-es, ritkán dim) — a részletesebbekhez
  (maj7, m7, sus4, basszushang…) vedd ki az „egyszerű akkordok” jelölőt a fájlok behúzása előtt.
  A becsült akkord nem mindig tökéletes — a fájl szövegszerkesztővel javítható, soronként
  `[perc:mp.század]Akkord`, pl. `[00:25.40]Dm`.
- **Magyar jelölés:** a vezérlő mindig magyar akkordneveket mutat (H = angol B, B = angol Bb).
  A fájlokban angol jelölés marad, ezt nem kell átírni.
- **Hangnem (transzponálás):** a vezérlő „Hangnem” sorában a **− lejjebb / + feljebb** gombok
  fél hanggal tolják el az akkordokat, a **C** gomb C-dúrba (moll dalnál a-mollba) teszi, a **↺**
  visszaállítja az eredetit. A szöveg és az időzítés nem változik. A beállítás dalonként megmarad
  (a Firebase-ben, minden vezérlőn ugyanaz). Az „Akkordok magától C-dúrba” jelölővel (alapból be)
  minden dal magától C-dúrban / a-mollban jön fel, amelyiknél nincs külön beállítás.
  Az eredeti hangnemet a vezérlő az akkordokból becsüli — ha egy dal hangnemet vált, vagy rosszul
  találja el, a −/+ gombokkal kézzel állítható.

## Chord AI-ból készült karaoke dalok

- A **Chord AI karaoke** lapon a Chord AI két exportjából készül karaoke:
  a **MIDI** (a felvétel kísérete, a felvétel időzítésével) és a **.txt / .chordpro** (szöveg az akkordok helyével).
- A MIDI-ből kiolvasott akkordváltásokhoz illeszti a szöveg akkordjait: az akkordos szavak ideje pontos,
  a többié becsült. Ezért ezeknél a daloknál **a szöveg soronként halad** (az LRC-ben `[highlight:line]`), nem szótagonként.
- A sorok kezdete a lapon igazítható: a YouTube-videót betöltve, a sor elején a ⏱ gombot (Szóköz) nyomva; a szöveg javítható, és próba-lejátszással ellenőrizhető.
- Mentéskor a `Karaoke/960-ChordAI/` mappába kerül (960xx számmal), mellé az `.akkord.lrc`, a Chord AI MIDI (`.chordai.mid`)
  és a (javított) szöveg (`.chordai.chordpro`) — így a lapon később újra megnyitható és javítható.
  A `karaoke-songs.js`-ben `chordai: true` jelöli. A karaoke vezérlő kiírja, hogy Chord AI-ból készült.


# Ritmus a keyboardon (MIDI)

A **Dal vezérlő** és a **Karaoke vezérlő** dalváltáskor el tudja küldeni a keyboardnak a dalhoz
tartozó ritmust — ugyanúgy, mint a BandHelper: **Bank MSB** (CC 0), **Bank LSB** (CC 32) és **Program Change**.

- A vezérlőn a **🎹 Ritmus a keyboardon (MIDI)** sorra kattintva nyílik le.
- Először a **🎹 MIDI bekapcsolása** gomb (a böngésző engedélyt kér — ezt egyszer kell megadni gépenként).
  Utána válaszd ki a kimenetet (a keyboardot).
- A kiválasztott dalnál írd be a **Csatorna / MSB / LSB / Program** számokat (0–127, ugyanúgy, mint a BandHelperben;
  csatorna üresen = 16), próbáld ki a **▶ Küldés most** gombbal, és ha jó, **💾 Mentés ehhez a dalhoz**.
- Dalváltáskor magától elküldi (kikapcsolható). Üres mezőt nem küld.
- A beállítások a Firebase-ben vannak (`midiRitmus`), így minden gépen ugyanazok. A PDF-es és a karaoke
  változat külön beállítást kap.
- Csak **Chrome / Edge** böngészőben működik (Windows, Android); iPhone/iPad Safari nem tud MIDI-t küldeni.
  A keyboard USB-n (vagy USB-MIDI kábellel) csatlakozzon ahhoz a géphez, amin a vezérlő fut.
- **MIDI híd (`MidiHid.html`):** ha a vezérlő iPaden fut (ott a böngésző nem tud MIDI-t küldeni), a keyboardra egy
  Android telefont (USB OTG adapterrel) vagy laptopot kell dugni, és azon Chrome-ban megnyitni a MIDI híd oldalt.
  Ez figyeli mindkét vezérlőt, és dalváltáskor elküldi a ritmust. A képernyőt ébren tartja, amíg az oldal elöl van.

# Közös nézői oldal (egy QR-kód)

A nézőknek elég **egy QR-kód: `viewer.html`**. Amelyik vezérlőn utoljára dalt választottak, a nézők telefonja
magától arra lép át: Dal vezérlő → PDF-es kijelző, Karaoke vezérlő → karaoke kijelző (`nezo-valto.js`).
A karaokén a Start / Szünet nem számít dalváltásnak. A régi `viewerKaraoke.html` QR-kód is ugyanígy működik.
Ha egy kijelzőn ezt nem akarod, nyisd meg `?csak` végződéssel (pl. `viewerKaraoke.html?csak`) — az mindig a saját fajtáját mutatja.
- **A keyboard ritmusának indítása a karaokéval** (ritmus-panel, alapból BE): a karaoke Start gombja (pedál) MIDI Start-ot küld
  a keyboardnak, a Szünet / Stop / dalváltás MIDI Stop-ot, a folytatás Continue-t. Elölről induláskor mindig 5 mp visszaszámlálás van; ha a dalhoz meg van
  adva az **intro hossza (ütem)**, a ritmus úgy indul, hogy az intró pontosan a visszaszámlálás végén érjen véget (hosszabb intrónál
  azonnal, és az ének az intró végén kezdődik). Az intro a ritmus-panelen vagy az akkordszerkesztő 🎹 Ritmus fülén állítható. Csak a ritmus-beállítással rendelkező daloknál, azon a gépen,
  amelyikre a keyboard rá van dugva (vezérlő vagy MIDI híd).
  A parancs alapból a **Ketron Intro/Ending 1 gombja SysEx-ként** (`F0 26 79 03 0F 7F F7`, Ferenc „intro/ending1” makrójából;
  a sima Start/Stop gomb: `F0 26 79 03 12 7F F7`) — ugyanaz a
  nyomás indít és megállít, ezért a program nyilvántartja, megy-e a ritmus. Átállítható szabványos MIDI Start/Stop-ra; a beállítás
  minden gépen ugyanaz. A böngésző ehhez SysEx-engedélyt kér (egyszer).
  Külön kód adható meg **indításkor** és **szünet / stop / dal vége** esetére (pl. Intro/Ending gomb: indításkor intróval indul,
  megállításkor befejezéssel áll le). A dal végén a karaoke vezérlő magától leáll, ilyenkor is a megállító kód megy ki.
  **Mellé CC is** (ki-be kapcsolható; alapból 1-es csatorna, CC 19): indításkor 127, megállításkor 0 — mint a lábpedál; pl. az iPad
  ritmusgép-appjához (Turboboard), ha a Ketron helyett az iPad megy. A Start/Stop parancs „Nincs”-re is állítható (csak a CC menjen).
  **Ketron intro eltolás** (ki-be kapcsolható, mp-ben): indításkor a karaoke ennyivel később indul, hogy a Ketron intrója alatt
  ne fusson a szöveg. Minden gépen ugyanaz.
- **MIDI-parancsok pedálról / gombról a MIDI hídon** (alapból KI): bármilyen MIDI-eszköz (USB vagy Bluetooth) a híd gépéhez
  csatlakoztatva. Parancsok: Start / Szünet / Folytatás (szöveges nézetben menet közben: következő szakasz), Stop,
  következő / előző dal (alapból csak a kedvencek között), következő / előző szakasz. Mindegyikhez: típus (CC, hang, program,
  MIDI Start/Stop, SysEx) + szám + csatorna, vagy 🎓 Tanítás. Dupla jel szűrése állítható (alap 600 ms); amit a híd épp
  kiküldött, az visszhangként nem számít nyomásnak. A Start ugyanúgy indít, mint a vezérlő (intro + 5 mp visszaszámlálás). (`midi-pedal.js`)
- **📟 MIDI-monitor a MIDI hídon**: az utolsó üzenetek ki / be, az órajel csak villogó pontként (BPM-mel).
- **MIDI továbbítás (MIDI híd, `midi-thru.js`):** „Mindent továbbküld” (ki-be): minden bejövő MIDI-parancs (órajel nélkül) kimegy a
  kipipált kimenetekre — vissza ugyanarra az eszközre is (pl. Bluetooth-os Turboboard). Mellette egy 15 soros **átalakító táblázat**,
  soronként ki-be: ha bejön X (CC / hang / program / Start / Stop / SysEx), kimegy Y is (pl. CC 19 → Ketron SysEx). A táblázat és a
  kapcsoló közös (Firebase `midiRitmus/tovabb`), a kimenetek kiválasztása gépenként. Visszhang elleni védelem: ami épp tőlünk ment ki
  és 0,4 mp-en belül ugyanúgy visszajön, azt nem küldi újra.
