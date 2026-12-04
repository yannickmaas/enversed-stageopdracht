# Festivalcrew – samengevoegd concept

Prototype van het samengevoegde concept voor Enversed Studios: People Manager en Festivalcrew op één festivalterrein.
Spelers leiden festivalbezoekers één voor één met hekken naar het hoofdpodium, langs drie checkpoints en om magneten heen,
en kiezen tussendoor als crew bij meldingen die de meters en het terrein veranderen.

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
│   └── qrcode.js              QR-codes op het eindscherm (qrcode-generator, MIT-licentie)
├── src/
│   ├── main.js                Start van Phaser: configuratie en het laden van de scene
│   ├── scenes/
│   │   └── FestivalScene.js   Phaser-scene: gameloop en weergave van het speelveld
│   ├── game/
│   │   └── festival.js        Spelregels: dagen, bezoekers, hekken, checkpoints, magneten, meldingen en meters
│   └── camera/
│       └── camera.js          Koppeling met camera_bridge.py: blokherkenning en kalibratie (uit People Manager)
└── bridge/
    └── camera_bridge.py       Python-script dat de webcam uitleest en papieren blokken doorgeeft aan de game
```

`index.html` laadt de scripts in deze volgorde: `lib/` → `src/camera/camera.js` → `src/game/festival.js` →
`src/scenes/FestivalScene.js` → `src/main.js`.

## Bediening

Hekken zijn altijd de papieren blokken die de camera ziet. Touch werkt alleen voor de meldingen
(en om het spel te starten of verder te gaan); tikken op het speelveld doet niets.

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
de magneet eronder, een hand erboven). Het verdwijnt pas als de vorm **helemaal** weg is: als minder dan 15% van de
rechthoek nog de kleur van een blok heeft, gedurende 0,6 seconde. Instellen bovenin `bridge/camera_bridge.py`:
`LOCK_AFTER_S`, `LOCK_KEEP_MIN`.

## Blokken

De camera herkent twee soorten blokken als hek:

- **Wit papier:** lichter dan het scherm eromheen.
- **De grijze staaf:** grijs heeft (bijna) geen kleur, dus hij valt op tegen het kleurrijke speelveld, ook als hij niet lichter is.

De instellingen staan bovenaan `bridge/camera_bridge.py` (`GREY_V_MIN`, `GREY_S_MAX`, `GREY_SAT_CONTRAST_MIN`).
Op het speelveld zelf staat daarom niets wits of grijs: vaste hekken zijn bruin, de golfkar is geel en de zijmuren zijn paars.

## Versies met een call-to-action (veldtest)

Open `versies.html` voor een overzicht. Elke versie is `index.html?cta=` met een letter:

| Versie | Call-to-action |
| ------ | -------------- |
| A | Geen (controle) |
| B | Boodschap op het eindscherm |
| C | QR-code naar Enversed Studios |
| D | Boodschap verweven in het spel (startmelding, de melding, eindscherm) |
| E | Crewprofiel + QR-code als souvenir |

`?cta=wissel` geeft elke nieuwe speler de volgende versie. Elke gespeelde dag wordt in de browser gelogd; druk op **L** om de log als CSV te downloaden. Zet bij `CTA_URL` in `src/game/festival.js` het adres van de Enversed Studios-pagina; de QR-links krijgen per versie een eigen `utm_campaign`. De QR-codes worden getekend met `lib/qrcode.js` (qrcode-generator, MIT-licentie), dus zonder internet.

## Instellingen

De belangrijkste waarden staan bovenaan in `src/game/festival.js`:

| Waarde        | Betekenis                                                        |
| ------------- | ---------------------------------------------------------------- |
| `VISITORS`    | Aantal bezoekers per festivaldag                                 |
| `NEXT_PAUSE`  | Seconden tussen twee bezoekers                                   |
| `STUCK_S`     | Na hoeveel seconden een vastgelopen bezoeker opnieuw binnenkomt  |
| `LEVELS`      | Per dag: obstakels, checkpoints, magneten, aantal hekken en doel |
| `MAGNET`      | Trekkracht en grijpafstand van de magneten                       |
| `CARD_S`      | Seconden om bij een melding te kiezen                            |

## Testen

- Het resultaat van de laatste dag wordt in de browser bewaard (tabblad Resultaat).
- De game werkt op telefoon en desktop; op een telefoon wordt de tekst groter en vult het speelveld de breedte.
