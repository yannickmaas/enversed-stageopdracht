# Festivalcrew – samengevoegd concept

Prototype van het samengevoegde concept voor Enversed Studios: People Manager en Festivalcrew op één festivalterrein.
Jij bent de crewleider en bouwt in drie dagen het festival op. Met blokken (hekken) leid je bezoekers langs de stands
(Schoonmaak, Bar, EHBO, Stroomkast) naar de finish bij het hoofdpodium. Een dag is klaar zodra één bezoeker langs alle 3
stands van die dag naar de finish is gelopen; tot dan blijven er bezoekers komen. Hoe minder bezoekers je nodig hebt, hoe
beter (goed ≤ 4, matig ≤ 8, daarboven kan beter). Elke stand vult zijn eigen meter (zie hieronder). Magneten duwen bezoekers opzij en sturen ze een andere kant op. De dagen lopen direct in elkaar
over; elke dag komt er één probleem bij, van de zwakste meter. Na zondag volgt een kort eindscherm (met de call-to-action) en daarna weer het
startscherm. Er is geen startscherm: zonder spelers loopt de echte vrijdag gewoon door (bezoekers komen binnen, verdwalen), maar er telt niets. Pas als er een blok ligt, begint het spel echt. Op het startscherm staan
?-knopjes die uitleggen wat elk onderdeel is.

**Festivalmeters.** Elke stand vult zijn eigen meter: Schoonmaak → Onderhoud, Bar → Sfeer, EHBO → Veiligheid,
Stroomkast → Elektriciteit. Elke bezoeker bij een stand laat die meter 4% stijgen (`STAND_GAIN`); de meters beginnen
elk weekend op 20%. Volle meters laten het festival zichtbaar groeien: bij 50% en 75% komen er prullenbakken en
bloembakken (Onderhoud), confetti (Sfeer), stewards (Veiligheid) en lichtjes en spotlights (Elektriciteit). Na zondag
staan de meters op het eindscherm, en na elke dag in het tabblad Resultaat. Er zijn geen munten meer.

**Eindscherm: niveau en cases.** Na zondag staat waar je festival uitkomt op een balk met vijf niveaus
op basis van het aantal bezoekers dat je het hele weekend nodig had (Topfestival ≤ 12, Groot festival ≤ 18,
Stadsfestival ≤ 24, Dorpsfeest ≤ 32, daarboven Buurtfeestje; `TIERS`), plus per dag het aantal bezoekers en het oordeel.

**Stands = cases van Enversed Studios.** De vier stands (checkpoints) zijn de vier cases uit het research document
(hoofdstuk 07). Volgens de principes *Mechanic With Purpose* en *Experience the Expertise* wordt een case niet in tekst
uitgelegd: de stand doet waar de case over gaat als een bezoeker er aankomt. Bar = Sendcloud (Delivery Dash, power-ups) →
**Boost!** (bezoeker loopt even sneller); Schoonmaak = Alpheios (cleanroom: goed en fout zien) → **Schoon!** (glinstering);
Stroomkast = Windpark Krammer (360°-tour windturbine) → **Rugwind!** (bezoeker wordt even vooruit geblazen); EHBO =
Midpoint Brabant (vrachtwagenkeuring) → **Gekeurd ✓** (bezoeker staat even stil). De hekken (blokken) zijn gewone hekken.
De effecten zijn in alle CTA-versies gelijk; alleen wat je van de case ziet verschilt: A geen naam, B de casenaam onder
elke stand, C ook "Sendcloud: Boost!" bij aankomst, D ook een korte terugblik na zondag, E ook een QR-code naar de cases
(`CASES`, koppeling stand–case in `METERS`).

**Problemen per dag.** De zwakste meter bepaalt het probleem van zaterdag en zondag: Onderhoud → modder,
Veiligheid → de magneet duwt harder en verder, Elektriciteit → stroomstoring, Sfeer → een rij die de doorgang blokkeert.

**Inactiviteit.** Activiteit = een blok neerleggen, verschuiven of weghalen (camera), of tikken/slepen (touchversie).
- Vrijdag begint door activiteit (een blok op het idle scherm).
- Zaterdag en zondag tellen pas na nieuwe activiteit op die dag ("Verleg een blok om verder te spelen", 20 s;
  `WAIT_S`). Tot dan lopen er bezoekers zoals op het idle scherm, maar er telt niets. Zonder activiteit gaat het spel
  terug naar het idle scherm en wordt er niets meer geboekt. Wie na vrijdag wegloopt en de blokken laat liggen, krijgt
  dus geen resultaten op zaterdag en zondag.
- Tijdens een dag: 45 s geen activiteit (`DAY_IDLE_S`) → terug naar het idle scherm. Een dag duurt ongeveer 30 s,
  dus wie een goede route heeft gebouwd en toekijkt, wordt niet onderbroken.
- Eindscherm: na 14 s (25 s bij een QR-code) terug naar het idle scherm.

## Mappenstructuur

Festivalcrew draait op **Phaser 3.90.0**. Phaser start het spel, draait de gameloop en toont het speelveld;
de spelregels staan los daarvan in `src/game/festival.js`.

```
samengevoegd-concept/
├── index.html                 Pagina: tabbladen (Spelen, Uitleg, Resultaat), speelveld en camerastatus
├── versies.html               Overzicht van de vijf call-to-action-versies (A–E)
├── css/
│   └── style.css              Opmaak van de pagina en de mobiele weergave
├── lib/
│   ├── phaser.min.js          Phaser 3.90.0 (lokaal, dus ook zonder internet)
│   └── qrcode.js              QR-codes op het eindscherm na zondag (qrcode-generator, MIT-licentie)
├── src/
│   ├── main.js                Start van Phaser: configuratie en het laden van de scene
│   ├── scenes/
│   │   └── FestivalScene.js   Phaser-scene: gameloop en weergave van het speelveld
│   ├── game/
│   │   └── festival.js        Spelregels: dagen, bezoekers, hekken, stands en magneten
│   └── camera/
│       └── camera.js          Koppeling met camera_bridge.py: blokherkenning en kalibratie (uit People Manager)
└── bridge/
    └── camera_bridge.py       Python-script dat de webcam uitleest en papieren blokken doorgeeft aan de game
```

`index.html` laadt de scripts in deze volgorde: `lib/` → `src/camera/camera.js` → `src/game/festival.js` →
`src/scenes/FestivalScene.js` → `src/main.js`.

## Bediening

Hekken zijn altijd de papieren blokken die de camera ziet. Touch werkt alleen voor de ?-knopjes op het startscherm
en om het eindscherm weg te tikken; tikken op het speelveld maakt geen hek.

**Testen zonder camera:** open `index.html?hekken=touch`. Dan plaats je hekken met touch of muis:
tik voor een hek, sleep om te verplaatsen, ⟳ om te draaien en ✕ om weg te halen.

## Spelen met camera en papieren blokken

1. Installeer eenmalig de Python-pakketten: `pip install opencv-python numpy websockets`
2. Start de bridge op de pc met de webcam: `python bridge/camera_bridge.py`
3. Open `index.html` **lokaal** in Google Chrome op dezelfde pc.
4. Druk op **K** om te kalibreren. Esc stopt de kalibratie.
5. Zit de blauwe rand na het kalibreren nog net naast of om het papier, stel dan fijn af:
   **pijltjes** verschuiven alles 1 eenheid (met Shift 5), **N** en **M** maken de blokken 1% kleiner of groter,
   **0** zet de fijnafstelling terug. De instelling blijft bewaard; een nieuwe kalibratie (K) begint weer bij nul.

Draait de bridge op een andere pc, open dan `index.html?bridge=ws://<ip-adres>:8765`.


### Blokken vastzetten

Ligt een blok **2 seconden stil met dezelfde vorm**, dan zet de bridge het vast (in het camerabeeld: blauwe rand,
"vastgezet"). Een vastgezet blok blijft in het spel, ook als de herkenning het even afkeurt (gloed van een lamp,
de magneet eronder, een hand erboven). Het verdwijnt pas als de vorm weg is. De vorm telt als aanwezig zolang minstens 15% van de rechthoek de kleur
van een blok heeft, duidelijk meer dan het veld er direct omheen, en het er nog net zo uitziet als bij het vastzetten.
Is dat 0,6 seconde niet zo, dan wordt het blok losgelaten. Alleen een blok dat echt goedgekeurd is (in minstens 80% van
de beelden) en duidelijk afsteekt tegen het veld wordt vastgezet. Verspringt een vastgezet blok of verandert het van vorm,
dan is het niet meer vast. Wordt een vastgezet blok 5 seconden niet echt herkend, dan wordt het ook losgelaten
(`LOCK_MAX_UNSEEN_S`), zodat er geen spookblokken blijven staan. Instellen bovenin `bridge/camera_bridge.py`:
`LOCK_AFTER_S`, `LOCK_KEEP_MIN`.

### Stil liggen in het speelveld

De game zelf houdt een neergelegd blok stil (`src/camera/camera.js`). Wat de camera doorgeeft wordt eerst
gemiddeld (`WALL_AVG_MS`). Ligt een blok 0,6 seconde (`WALL_SETTLE_MS`) stil, dan staat het vast: het verschuift alleen
nog als het echt verplaatst is: meer dan 60% van zijn halve korte zijde (`WALL_MOVE_FRAC`), meer dan 30% groter of kleiner
(`WALL_SIZE_FRAC`) of meer dan 12 graden gedraaid (`WALL_TURN_DB`). Valt het blok even weg uit de herkenning (een hand
erboven, knipperen), dan blijft het 1,2 seconde staan (`WALL_KEEP_MS`). Geeft de bridge hetzelfde blok een nieuw nummer,
dan blijft het hek gewoon liggen.
Blokken kunnen niet in elkaar verschijnen: een nieuw blok dat over een liggend blok valt, wordt genegeerd, en een
verschuiving die een blok in een ander blok zou duwen ook. Tegen elkaar aan leggen mag (`WALL_OVERLAP_IN`).
De bridge doet hetzelfde bij de bron: ziet hij één blok meerdere keren (via twee kleurprofielen of een tweede vorm
in een andere hoek), dan houdt hij alleen de grootste vorm en maakt hij geen nieuw blok binnen een bestaand blok (`OVERLAP_IN`).

## Blokken vastzetten

Ligt een blok **2 seconden stil met dezelfde vorm**, dan zet de bridge het vast (in het camerabeeld: blauwe rand,
"vastgezet"). Een vastgezet blok blijft in het spel, ook als de herkenning het even afkeurt (gloed van een lamp,
de magneet eronder, een hand erboven). Het verdwijnt pas als de vorm weg is. De vorm telt als aanwezig zolang minstens 15% van de rechthoek de kleur
van een blok heeft, duidelijk meer dan het veld er direct omheen, en het er nog net zo uitziet als bij het vastzetten.
Is dat 0,6 seconde niet zo, dan wordt het blok losgelaten. Alleen een blok dat echt goedgekeurd is (in minstens 80% van
de beelden) en duidelijk afsteekt tegen het veld wordt vastgezet. Verspringt een vastgezet blok of verandert het van vorm,
dan is het niet meer vast. Wordt een vastgezet blok 5 seconden niet echt herkend, dan wordt het ook losgelaten
(`LOCK_MAX_UNSEEN_S`), zodat er geen spookblokken blijven staan. Instellen bovenin `bridge/camera_bridge.py`:
`LOCK_AFTER_S`, `LOCK_KEEP_MIN`.

### Tegen spookblokken: blokmaat en hand-regel

Twee extra controles, allebei aan en uit te zetten in het cameravenster (bewaard in `bridge/block_settings.json`):

- **Blokmaat (G meten, Z aan/uit).** Leg één blok op het donkere (idle) veld en druk **G**. Daarna telt alleen een vorm
  van ongeveer die lengte en breedte (±25%, `SIZE_TOL`). Grote lichtvlakken, kleine flitsen en tekst vallen af; in het
  cameravenster staan ze rood als "maat ...". Meet opnieuw als de camera hoger of lager komt te hangen.
- **Hand-regel (H aan/uit).** Een nieuw blok telt pas als er net daarvoor een hand of arm rondom bewoog. Een spookblok
  verschijnt zonder dat er iets beweegt en blijft oranje "wacht op hand" in het cameravenster; het gaat niet naar de game.
  Lopende bezoekers in de game zijn te klein om als hand te tellen, en een wissel van het hele scherm (nieuwe dag) telt niet.
  Hapert de herkenning van een goedgekeurd blok even, dan hoeft er op die plek 30 seconden lang geen nieuwe hand te komen.
  Instellen: `HAND_RING_MIN` (lager = sneller goedgekeurd), `HAND_WINDOW_S`; met `--debug` zie je per wachtend blok hoeveel beweging er was.

## Blokken

**Blokkleur aanleren (elk soort blok, elk licht).** Leg een blok op het veld en houd **Shift** ingedrukt terwijl je in het
cameravenster op het blok klikt. De bridge onthoudt de kleur (`bridge/block_colour.json`) en herkent daarna elke
rechthoek in die kleur, op de tint: lichter of donkerder licht maakt niet uit. Verandert het licht sterk, klik dan
nog eens met Shift op het blok: elk monster komt erbij. **U** vergeet alle aangeleerde kleuren. Een vorm telt alleen als
het een rechthoek is (geen dunne streep) en het veld eromheen duidelijk een andere kleur heeft.

De camera herkent twee soorten blokken als hek:

- **Wit papier:** lichter dan het scherm eromheen.
- **De grijze staaf:** grijs heeft (bijna) geen kleur, dus hij valt op tegen het kleurrijke speelveld, ook als hij niet lichter is.

De instellingen staan bovenaan `bridge/camera_bridge.py` (`GREY_V_MIN`, `GREY_S_MAX`, `GREY_SAT_CONTRAST_MIN`).
Op het speelveld zelf staat daarom niets wits of grijs: vaste hekken zijn bruin, de golfkar is geel en de zijmuren zijn paars.

## Versies met een call-to-action (veldtest)

Open `versies.html` voor een overzicht. Elke versie is `index.html?cta=` met een letter:

| Versie | Call-to-action |
| ------ | -------------- |
| A | Controle: stands zonder case |
| B | Casenaam onder elke stand |
| C | Casenaam + korte uitroep bij aankomst op een stand |
| D | C + terugblik op de cases na zondag |
| E | D + QR-code naar de cases (showcases) |

`?cta=wissel` geeft elke nieuwe speler de volgende versie. Elke gespeelde dag wordt in de browser gelogd; druk op **L** om de log als CSV te downloaden. Zet bij `CTA_URL` in `src/game/festival.js` het adres van de Enversed Studios-pagina; de QR-links krijgen per versie een eigen `utm_campaign`. De QR-codes worden getekend met `lib/qrcode.js` (qrcode-generator, MIT-licentie), dus zonder internet.

## Instellingen

De belangrijkste waarden staan bovenaan in `src/game/festival.js`:

| Waarde        | Betekenis                                                        |
| ------------- | ---------------------------------------------------------------- |
| `VISITORS`    | Aantal bezoekers per festivaldag                                 |
| `NEXT_PAUSE`  | Seconden tussen twee bezoekers                                   |
| `STUCK_S`     | Na hoeveel seconden (7) een vastgelopen bezoeker verdwaalt       |
| `LEVELS`      | Per dag: stands (`st`), verhaal (`story`), extra obstakel (`extra`), aantal hekken en doel |
| `MAGNET`      | Trekkracht en grijpafstand van de magneten                       |
| `STAND_GAIN`  | Hoeveel procent een meter stijgt per bezoeker bij een stand      |

## Testen

- Het resultaat van de laatste dag wordt in de browser bewaard (tabblad Resultaat).
- De game werkt op telefoon en desktop; op een telefoon wordt de tekst groter en vult het speelveld de breedte.
