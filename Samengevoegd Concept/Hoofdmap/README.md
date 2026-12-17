# Festivalcrew – eindversie (versie C)

Festivalcrew is een installatie voor **Enversed Studios**. Jij bent de crewleider en bouwt in drie dagen het festival op.
Met blokken (hekken) leid je bezoekers langs drie stands naar de finish bij het hoofdpodium.

**Inhoud**

1. [Het spel](#het-spel)
2. [Aangepast na de veldtest](#aangepast-na-de-veldtest-8-december-2026)
3. [Starten](#starten)
4. [Bediening](#bediening)
5. [Blokken](#blokken)
6. [Herkenning meten](#herkenning-meten)
7. [3D-modellen aanpassen](#3d-modellen-aanpassen)
8. [Mappenstructuur](#mappenstructuur)
9. [Log](#log)
10. [Instellingen](#instellingen)
11. [Testen](#testen)

---

## Het spel

### Spelregels

- Een dag is klaar zodra **één bezoeker langs alle 3 stands** van die dag naar de finish is gelopen. Tot dan blijven
  er bezoekers komen.
- Hoe minder bezoekers je nodig hebt, hoe beter:
  - **Goed:** 8 bezoekers of minder
  - **Matig:** 15 bezoekers of minder
  - **Kan beter:** meer dan 15 bezoekers
- Er komt elke 2 seconden een nieuwe bezoeker, ook terwijl je nog bouwt. De grenzen komen daarom uit de veldtest:
  het ontwerpdoel was hooguit 8 bezoekers per dag, en met versie C hadden spelers er gemiddeld 15 nodig.
- Na zondag krijg je een festivalniveau op basis van alle bezoekers van het weekend: **Topfestival** (elke dag goed,
  tot 24), **Groot festival** (25–36), **Stadsfestival** (37–45), **Dorpsfeest** (46–60) en **Buurtfeestje** (61 of meer).
- De dagen (vrijdag, zaterdag, zondag) lopen direct in elkaar over. Na zondag volgt een kort eindscherm en daarna
  weer het idle scherm.
- Zonder spelers loopt de echte vrijdag gewoon door (bezoekers komen binnen en verdwalen), maar er telt niets.
  Pas als er een blok ligt, begint het spel echt.

### Stands = cases van Enversed Studios

De vier stands zijn de vier cases uit het research document (hoofdstuk 07). Komt een bezoeker bij een stand aan, dan
doet de stand waar de case over gaat:

- **Bar = Sendcloud → Boost!** De bezoeker loopt even sneller.
- **Schoonmaak = Alpheios → Schoon!** Glinstering.
- **Stroomkast = Windpark Krammer → Rugwind!** De bezoeker wordt even vooruit geblazen.
- **EHBO = Midpoint Brabant → Gekeurd ✓** De bezoeker staat even stil.

### Inactiviteit

Activiteit = een blok neerleggen, verschuiven of weghalen (camera), of tikken/slepen (touchversie).

- **Vrijdag** begint door activiteit (een blok op het idle scherm).
- **Zaterdag en zondag** tellen pas na nieuwe activiteit op die dag ("Verleg een blok om verder te spelen", 20 s;
  `WAIT_S`). Zonder activiteit gaat het spel terug naar het idle scherm.
- **Tijdens een dag:** 45 s geen activiteit (`DAY_IDLE_S`) → terug naar het idle scherm.
- **Eindscherm:** na 14 s terug naar het idle scherm.

---

## Aangepast na de veldtest (8 december 2026)

- **Versie C is de enige versie.** Elke stand draagt de naam van zijn case, en bij aankomst verschijnt de uitroep
  ("✓ 1/3 · Sendcloud: Boost!"). De testversies A, B, D en E, `?cta=`, `versies.html` en de QR-code zijn weg.
- **3D case-modellen in de stands.** In elk vak staat een klein 3D-model van zijn case, met het naambordje erboven.
  Bezoekers lopen eroverheen.
  - **Bar:** Sendcloud, een pakketdepot met wolklogo en lopende band.
  - **Schoonmaak:** Alpheios, een cleanroom met medewerker in pak en draaiende filter.
  - **Stroomkast:** Windpark Krammer, een windturbine met draaiende wieken op een dijk.
  - **EHBO:** Midpoint Brabant, een vrachtwagen in een keuringsstraat met scanstraal.
- **3D obstakels.** De vaste obstakels (foodtruck, toiletten, merch, hek) zijn ook 3D-modellen, in dezelfde
  bovenaanzicht-projectie als het spel. Het model staat precies op de vorm op de grond waar bezoekers tegenaan botsen;
  die is gelijk gebleven. Een donkere rand, schaduw en het naambordje houden ze herkenbaar als obstakel. Obstakels met
  een andere maat vallen terug op het getekende blok.
- **Duidelijke checkpoints.** Elk vak heeft de kleur van zijn stand, een dikke rand met donkere omlijning, een geblokte
  vlag op de hoek, een ring die naar buiten pulseert, bewegende streepjes en pijlen die naar het vak wijzen.
- **Gehaalde stands en volgorde.** Haalt de voorste bezoeker een stand, dan krijgt het vak een groene rand en op de
  hoek een groen rondje met een vinkje en het volgnummer (✓1, ✓2, ✓3), in de volgorde waarin hij de stands haalde.
  De bolletjes bij zijn naam en bij "Doel" bovenin vullen zich in dezelfde volgorde, in de kleur van de stand.
- **Geen festivalmeters meer.** Ook de groei van het terrein (confetti, stewards enz.) en de meters op het eindscherm
  zijn weg. Het probleem per dag ligt nu vast: zaterdag modder, zondag een sterkere magneet.
- **Minder meldingen.** Geen tekst meer bij omleiden door een magneet of bij verdwalen; een vastgelopen bezoeker
  verdwijnt met een klein wolkje. Verdwaald en omgeleid worden nog wel geteld in de log.
- **Geen uitleg- en resultaatscherm.** De tabbladen Spelen, Uitleg en Resultaat zijn weg; het speelveld is het hele
  scherm. De ?-knopjes op het idle scherm blijven (zonder de uitleg over festivalmeters).

---

## Starten

### Met camera en blokken

1. Installeer eenmalig de Python-pakketten:
   ```bash
   pip install opencv-python numpy websockets
   ```
2. Start de bridge op de pc met de webcam:
   ```bash
   python bridge/camera_bridge.py
   ```
3. Open `index.html` **lokaal** in Google Chrome op dezelfde pc.
4. Druk op **K** om te kalibreren (zie [Kalibreren](#kalibreren-in-de-game)).

Draait de bridge op een andere pc, open dan `index.html?bridge=ws://<ip-adres>:8765`.

### Zonder camera

Open `index.html?hekken=touch`. Dan plaats je hekken met touch of muis (zie [Bediening](#bediening)).

---

## Bediening

Hekken zijn altijd de blokken die de camera ziet. Touch werkt alleen voor de ?-knopjes op het idle scherm en om het
eindscherm weg te tikken; tikken op het speelveld maakt geen hek.

### Kalibreren (in de game)

- **K:** kalibratie starten
- **Esc:** kalibratie stoppen
- **Pijltjes:** alles 1 eenheid verschuiven (met **Shift** 5)
- **N / M:** blokken 1% kleiner / groter
- **0:** fijnafstelling terugzetten
- **L:** log downloaden als CSV

Zit de blauwe rand na het kalibreren nog net naast of om het blok, stel dan fijn af met de pijltjes, N, M en 0.
De instelling blijft bewaard; een nieuwe kalibratie (K) begint weer bij nul.

### In het cameravenster (bridge)

- **Z:** wisselen tussen zwarte blokken, witte blokken of beide
- **Shift + klik:** blokkleur aanleren (klik op een blok)
- **U:** alle aangeleerde blokkleuren vergeten
- **M:** herkenningsmeting starten of afbreken

### Testen zonder camera (`?hekken=touch`)

- **Tik:** hek plaatsen
- **Sleep:** hek verplaatsen
- **⟳:** hek draaien
- **✕:** hek weghalen

Er is geen limiet op het aantal hekken.

---

## Blokken

### Soorten blokken

De camera herkent drie soorten blokken als hek:

- **Zwarte blokken:** veel donkerder dan het scherm eromheen (de duurzame blokken).
- **Wit papier en karton:** lichter dan het scherm eromheen.
- **De grijze staaf:** grijs heeft (bijna) geen kleur, dus hij valt op tegen het kleurrijke speelveld, ook als hij
  niet lichter is.

Met **Z** in het cameravenster kies je zwarte blokken, witte blokken of beide (bewaard in `camera_settings.json`).
De instellingen voor grijs staan bovenaan `bridge/camera_bridge.py` (`GREY_V_MIN`, `GREY_S_MAX`, `GREY_SAT_CONTRAST_MIN`).

### Blokkleur aanleren (elk soort blok, elk licht)

1. Leg een blok op het veld.
2. Houd **Shift** ingedrukt en klik in het cameravenster op het blok. De bridge onthoudt de kleur in
   `bridge/block_colour.json` en herkent daarna elke rechthoek in die kleur, op de tint: lichter of donkerder licht
   maakt niet uit.
3. Verandert het licht sterk, klik dan nog eens met Shift op het blok: elk monster komt erbij.

**U** vergeet alle aangeleerde kleuren. Een vorm telt alleen als het een rechthoek is (geen dunne streep) en het veld
eromheen duidelijk een andere kleur heeft.

### Kleuren op het speelveld

Op het speelveld zelf staat niets wits, grijs of houtkleurigs, omdat de camera dat als blok zou kunnen zien: het vaste
hek is petrolblauw (niet bruin, zodat het niet op houten jengablokken lijkt), de golfkar is geel en de zijmuren zijn paars.

### Blokken vastzetten (bridge)

Ligt een blok **2 seconden stil met dezelfde vorm**, dan zet de bridge het vast (in het camerabeeld: blauwe rand,
"vastgezet").

- **Blijft staan:** een vastgezet blok blijft in het spel, ook als de herkenning het even afkeurt (gloed van een lamp,
  de magneet eronder, een hand erboven).
- **Wanneer de vorm nog telt:** zolang minstens 15% van de rechthoek de kleur van een blok heeft, duidelijk meer dan
  het veld er direct omheen, en het er nog net zo uitziet als bij het vastzetten. Is dat 0,6 seconde niet zo, dan wordt
  het blok losgelaten.
- **Alleen echte blokken:** alleen een blok dat echt goedgekeurd is (in minstens 80% van de beelden) en duidelijk
  afsteekt tegen het veld wordt vastgezet.
- **Loslaten:** verspringt een vastgezet blok of verandert het van vorm, dan is het niet meer vast. Wordt een
  vastgezet blok 5 seconden niet echt herkend, dan wordt het ook losgelaten (`LOCK_MAX_UNSEEN_S`), zodat er geen
  spookblokken blijven staan.

Instellen bovenin `bridge/camera_bridge.py`: `LOCK_AFTER_S`, `LOCK_KEEP_MIN`.

### Stil liggen in het speelveld (game)

De game zelf houdt een neergelegd blok stil (`src/camera/camera.js`):

- **Middelen:** wat de camera doorgeeft wordt eerst gemiddeld (`WALL_AVG_MS`).
- **Vastleggen:** ligt een blok 0,6 seconde stil (`WALL_SETTLE_MS`), dan staat het vast. Daarna verschuift het alleen
  nog als het echt verplaatst is:
  - meer dan 60% van zijn halve korte zijde verschoven (`WALL_MOVE_FRAC`);
  - meer dan 30% groter of kleiner (`WALL_SIZE_FRAC`);
  - meer dan 12 graden gedraaid (`WALL_TURN_DB`).
- **Even weg:** valt het blok even weg uit de herkenning (een hand erboven, knipperen), dan blijft het 1,2 seconde
  staan (`WALL_KEEP_MS`).
- **Nieuw nummer:** geeft de bridge hetzelfde blok een nieuw nummer, dan blijft het hek gewoon liggen.

### Geen blokken in elkaar

- **In de game:** een nieuw blok dat over een liggend blok valt, wordt genegeerd, en een verschuiving die een blok in
  een ander blok zou duwen ook. Tegen elkaar aan leggen mag (`WALL_OVERLAP_IN`).
- **In de bridge:** ziet hij één blok meerdere keren (via twee kleurprofielen of een tweede vorm in een andere hoek),
  dan houdt hij alleen de grootste vorm en maakt hij geen nieuw blok binnen een bestaand blok (`OVERLAP_IN`).

---

## Herkenning meten

### Live per blok

Het label van elk blok in het cameravenster toont live in hoeveel procent van de camerabeelden van de laatste
10 seconden het blok echt herkend is, bijvoorbeeld **"#1 blok 93%"**. Momenten dat de bridge een blok alleen vasthoudt
(hand erboven, even weggevallen) tellen niet als herkend. Instellen met `RATE_WINDOW_S` bovenaan
`bridge/camera_bridge.py`.

### Meting (toets M)

1. Leg de blokken op het veld, bijvoorbeeld één in elke hoek.
2. Druk **M** in het cameravenster (niet in de game: daar is M een kalibratietoets).
3. Blijf uit beeld. De bridge zoekt 2 seconden waar de blokken liggen en telt daarna 30 seconden lang per camerabeeld
   of elk blok herkend wordt.

Voortgang en resultaat staan in het venster **Detection Mask**: elk blok omcirkeld met zijn percentage, en in het
midden datum, duur, aantal camerabeelden, het percentage per blok, het gemiddelde en hoe vaak er iets herkend werd
waar geen blok ligt. Het resultaat blijft staan tot de volgende meting en staat ook in de terminal.

- **Gemiddeld herkend:** de herkenning per camerabeeld.
- **In de game aanwezig:** telt ook de momenten dat de bridge een blok vasthoudt dat heel even wegvalt (wat de game
  echt ontvangt).

Verder:

- Nog een keer **M** tijdens de meting breekt hem af.
- Standaard verwacht de meting 4 blokken; een blok dat niet gevonden wordt telt als 0%.
- Ander aantal of andere duur: `--measure-blocks 6`, `--measure-seconds 60`.

---

## 3D-modellen aanpassen

De modellen zijn in three.js gebouwd. De bronbestanden staan in `tools/render3d`; render met een lokale webserver op
poort 8125 in `tools/render3d`.

**Case-modellen** (`src/game/case_sprites.js`, 12 frames, plus een snellere versie bij aankomst)

1. Wijzig `tools/render3d/models.html`.
2. Render met `node tools/render3d/render.js <map> 12`.
3. Zet de frames om naar sprite sheets van 240 × 200 per frame.

**Obstakels** (`src/game/obstacle_sprites.js`)

1. Wijzig `tools/render3d/obstacles.html`.
2. Render met `node tools/render3d/render_obst.js <map>`.
3. Bouw het bestand met `python3 tools/render3d/build_obst.py <map> src/game/obstacle_sprites.js`.

---

## Mappenstructuur

Festivalcrew draait op **Phaser 3.90.0**. Phaser start het spel, draait de gameloop en toont het speelveld;
de spelregels staan los daarvan in `src/game/festival.js`.

```
Festivalcrew/
├── index.html                   Pagina: speelveld en camerastatus
├── css/
│   └── style.css                Opmaak van de pagina en de mobiele weergave
├── lib/
│   └── phaser.min.js            Phaser 3.90.0 (lokaal, dus ook zonder internet)
├── src/
│   ├── main.js                  Start van Phaser: configuratie en het laden van de scene
│   ├── scenes/
│   │   └── FestivalScene.js     Phaser-scene: gameloop en weergave van het speelveld
│   ├── game/
│   │   ├── festival.js          Spelregels: dagen, bezoekers, hekken, stands en magneten
│   │   ├── case_sprites.js      3D case-modellen als sprite sheets
│   │   └── obstacle_sprites.js  3D obstakels
│   └── camera/
│       └── camera.js            Koppeling met camera_bridge.py: blokherkenning en kalibratie (uit People Manager)
├── bridge/
│   └── camera_bridge.py         Python-script dat de webcam uitleest en de blokken doorgeeft aan de game
└── tools/
    └── render3d/                Bronbestanden en scripts voor de 3D-modellen
```

`index.html` laadt de scripts in deze volgorde:
`lib/phaser.min.js` → `src/camera/camera.js` → `src/game/case_sprites.js` → `src/game/obstacle_sprites.js` →
`src/game/festival.js` → `src/scenes/FestivalScene.js` → `src/main.js`.

---

## Log

Elke gespeelde dag wordt in de browser gelogd. Druk op **L** om de log als CSV te downloaden.

Kolommen: tijd, versie, dag, bezoekers, niveau, podium, verdwaald, stands.

---

## Instellingen

### Game (`src/game/festival.js`)

- `VISITORS`: aantal bezoekers per festivaldag.
- `NEXT_PAUSE`: seconden tussen twee bezoekers.
- `STUCK_S`: na hoeveel seconden (7) een vastgelopen bezoeker verdwaalt.
- `LEVELS`: per dag de stands (`st`), het verhaal (`story`), het extra obstakel (`extra`), het aantal hekken (geen
  limiet meer: je mag onbeperkt hekken plaatsen) en het doel.
- `DAY_PROBLEM`: het nieuwe probleem per dag (zaterdag modder, zondag sterkere magneet).
- `HEIGHT`: hoogte waarmee elk obstakel rechtop getekend wordt.
- `MAGNET`: trekkracht en grijpafstand van de magneten.
- `WAIT_S`: wachttijd op activiteit aan het begin van zaterdag en zondag (20 s).
- `GOOD_MAX`, `OK_MAX`: grenzen voor goed (8) en matig (15) bezoekers per dag; `TIERS` voor het festivalniveau.
- `DAY_IDLE_S`: na hoeveel seconden zonder activiteit een dag terug gaat naar het idle scherm (45 s).

### Bridge (`bridge/camera_bridge.py`)

- `LOCK_AFTER_S`, `LOCK_KEEP_MIN`, `LOCK_MAX_UNSEEN_S`: blokken vastzetten en loslaten.
- `OVERLAP_IN`: geen nieuw blok binnen een bestaand blok.
- `GREY_V_MIN`, `GREY_S_MAX`, `GREY_SAT_CONTRAST_MIN`: herkenning van de grijze staaf.
- `RATE_WINDOW_S`: periode van het live herkenningspercentage per blok.

### Camera in de game (`src/camera/camera.js`)

`WALL_AVG_MS`, `WALL_SETTLE_MS`, `WALL_MOVE_FRAC`, `WALL_SIZE_FRAC`, `WALL_TURN_DB`, `WALL_KEEP_MS` en
`WALL_OVERLAP_IN`: zie [Stil liggen in het speelveld](#stil-liggen-in-het-speelveld-game).

---

## Testen

- Testen zonder camera: `index.html?hekken=touch`.
- De game werkt op telefoon en desktop; op een telefoon wordt de tekst groter en vult het speelveld de breedte.
