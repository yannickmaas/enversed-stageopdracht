/*
 * Festivalcrew – final version after the field test (version C: case name + exclamation at a stand)
 * The game rules: you are the crew leader and build up the festival in three days. Visitors come in at the entrance;
 * with blocks (fences) you guide them past the stands (Schoonmaak, Bar, EHBO, Stroomkast) to the finish at the main stage.
 * A stand shows with a check mark and a sequence number that, and when, it was reached. One day runs straight into the next.
 * Uses window.CAM from src/camera/camera.js if it is there; without a camera everything works with touch or mouse.
 * Phaser (src/scenes/FestivalScene.js) runs the game loop and shows the playing field: this file draws every
 * frame in the canvas `view`, which the scene shows as a Phaser texture. Input (touch/mouse) goes through `cv`,
 * Phaser's own canvas.
 */
(() => {
  const cv = document.getElementById('c'),
    view = document.createElement('canvas'),
    W = 792,
    H = 1152;
  let g = view.getContext('2d'); // let: the case models are drawn into their own canvas first (drawCaseAsset)
  view.width = W;
  view.height = H;
  // paper blocks seen by the camera are fences too (same collision); with the camera on, the field ignores touch
  // Every stand (checkpoint) is a real Enversed Studios case: the four projects from the research document
  // (ResearchDoc ch. 07). Following its principles 'Mechanic With Purpose' and 'Experience the Expertise', a case is
  // not explained in text: the stand does what the case is about when a visitor reaches it.
  //   Bar        - Sendcloud (Delivery Dash, power-ups)       -> Boost!     the visitor walks faster for a moment
  //   Schoonmaak - Alpheios (cleanroom: see good and wrong)   -> Schoon!    a sparkle
  //   Stroomkast - Windpark Krammer (360° tour of a turbine)  -> Rugwind!   a gust carries the visitor on, faster
  //   EHBO       - Midpoint Brabant (VR truck inspection)     -> Gekeurd ✓  the visitor is checked for a moment
  // The fences (paper blocks) are plain fences again.
  // The effects are the same in every CTA version (equal gameplay); only how much of the case you see differs.
  // Source: enversedstudios.com (portfolio pages, December 2026).
  const CASES = [
    { n: 'Sendcloud', fx: 'boost', w: 'Boost!', r: 'Delivery Dash: beursgame met power-ups' },
    { n: 'Alpheios', fx: 'clean', w: 'Schoon!', r: 'VR-training: zien wat je goed en fout doet' },
    { n: 'Windpark Krammer', fx: 'wind', w: 'Rugwind!', r: '360°-tour door een windturbine' },
    { n: 'Midpoint Brabant', fx: 'check', w: 'Gekeurd ✓', r: 'VR-training: vrachtwagens keuren' },
  ];
  let caseNext = 0,
    usedCases = new Set(),
    casePopAt = {};
  const camWalls = () =>
    window.CAM ? CAM.wallList().map((w) => ({ x: w.x, y: w.y, hw: w.hw, hh: w.hh, a: w.ar })) : [];
  const camOn = () => !!(window.CAM && CAM.state().connected);
  // Fences come only from the paper blocks (camera). Touch is only for the notifications, start and result screens.
  // For testing without camera: index.html?hekken=touch lets you place fences with touch or mouse.
  // The mobile version (festivalcrew-mobiel) sets window.FC_MOBILE: there are no paper blocks, so fences are placed by touch.
  const TOUCH_FENCES = !!window.FC_MOBILE || /[?&]hekken=touch\b/.test(location.search);
  const camLayer = document.createElement('canvas');
  camLayer.width = W;
  camLayer.height = H;
  const FONT = '"Baloo 2",system-ui,sans-serif';
  const C = {
    grass: '#79B357',
    grass2: '#6CA64C',
    path: '#E6CF95',
    pathEdge: '#D2B878',
    stage: '#2B1E4A',
    stageHi: '#E0337A',
    teal: '#19B3A6',
    sun: '#FFC94A',
    ink: '#2B1E4A',
    paper: '#FFF6E2',
    night: 'rgba(6,8,22,.965)',
    light: '#FFE7A8',
    red: '#E8453C',
    fence: '#F2A93B',
  };
  // Inactivity (see README): activity = a block is laid, moved or taken away (camera), or a tap/drag (touch version).
  //  - Every day only counts after activity in that day. Zaterdag and Zondag wait (WAIT_S) for a block to be moved;
  //    without it the game goes back to the idle screen and books nothing more. So nobody earns results on a day
  //    they did not play, e.g. when a player walks away after Vrijdag and leaves the blocks on the table.
  //  - During a day: no activity for DAY_IDLE_S -> idle screen. A day takes about 30 s, so watching a good route is fine.
  const NIGHT_S = 40,
    IDLE_S = 25,
    WAIT_S = 20,
    DAY_IDLE_S = 45,
    VISITORS = 10,
    NEXT_PAUSE = 2, // seconds between two visitors (they may overlap)
    STUCK_S = 7; // a visitor stuck this long gets lost (so visitors do not pile up) // day: 10 visitors, strictly one at a time; the next starts 6 s after the previous arrived or got lost

  // ---- Levels: one festival day each, harder every day (canvas units 792 x 1152) ----
  // obst: fixed obstacles (mover: drives between x0 and x1 at v px/s and pushes people) · mud: slows people down
  // path: sand path (looks only) · cable: cable trench from generator to fuse box; the night clues lie along it
  const SPOT_TXT = {
    sporen: {
      clue: true,
      t: 'Bandensporen over de kabelgoot',
      s: 'Hier is een zwaar voertuig overheen gereden.',
    },
    kabel: {
      clue: true,
      t: 'Kabel met kapotte isolatie',
      s: 'Het koper ligt bloot. Daar kan kortsluiting ontstaan.',
    },
    zekering: { clue: true, t: 'Zekering is doorgeslagen', s: 'In de verdeelkast naast het podium.' },
    jerrycan: {
      clue: false,
      t: 'Lege jerrycan bij de generator',
      s: 'Maar de generator stond niet eens aan.',
    },
    lampen: { clue: false, t: 'Podiumlampen op normale stand', s: 'Niet meer stroom dan gisteren.' },
  };
  const LEVELS = [
    {
      name: 'Vrijdag',
      fences: 3,
      goal: 4,
      st: ['stroom', 'sfeer', 'veilig'], // which stand each checkpoint is (same order as cps)
      story: ['Vrijdag: de poorten gaan open', 'Jij bent de crewleider. Breng een bezoeker langs alle 3 stands naar de finish 🏁.'],
      extra: null,
      vehicle: 'de foodtruck',
      gate: { x: 396, y: 118 },
      gates: [396],
      stage: { x: 16, y: 952, w: 230, h: 160 },
      obst: [
        { n: 'Foodtruck', x: 430, y: 420, hw: 110, hh: 46, a: 0, col: '#3E8ED0' },
        { n: 'Hek', x: 250, y: 660, hw: 115, hh: 9, a: 0.22, col: '#17A3A3' }, // Vrijdag slightly easier: shorter fence (was 140); teal, not brown: brown looks like the wooden (jenga) blocks to the camera
        { n: 'Toiletten', x: 640, y: 790, hw: 62, hh: 74, a: 0, col: '#8C6BC8' },
        { n: 'Merch', x: 150, y: 330, hw: 60, hh: 42, a: 0, col: '#E0337A' },
      ],
      mud: [],
      path: [
        [396, 118],
        [396, 500],
        [560, 700],
        [560, 900],
        [346, 1042],
      ],
      gen: { x: 690, y: 293 },
      fuse: { x: 93, y: 881 },
      cable: [
        [690, 300],
        [300, 566],
        [92, 880],
      ],
      spots: {
        sporen: [470, 518],
        kabel: [300, 566],
        zekering: [92, 880],
        jerrycan: [690, 300],
        lampen: [250, 1000],
      },
      cps: [
        [640, 350],
        [440, 580], // was [120, 520]: unreachable after checkpoint 1 without overlapping blocks
        [480, 870],
      ],
      mags: [[660, 590, 120]], // Vrijdag slightly easier: smaller magnet range (was 150)
    },
    // Zaterdag and Zondag: the same field as Vrijdag (see the block directly below), only the stands are placed differently,
    // plus one new obstacle per day (extra).
    {
      name: 'Zaterdag',
      fences: 3,
      goal: 4,
      st: ['onderhoud', 'veilig', 'stroom'],
      story: ['Zaterdag: het wordt drukker', 'Breng een bezoeker langs alle 3 stands naar de finish.'],
      extra: null, // the new problem of the day comes from the weakest meter (see consequence())
      vehicle: 'de golfkar van de crew',
      cps: [
        [250, 240],
        [160, 560],
        [460, 850],
      ], // tested: route 1-2-3-stage possible with 3 loose blocks
    },
    {
      name: 'Zondag',
      fences: 2,
      goal: 6,
      st: ['sfeer', 'onderhoud', 'stroom'],
      story: ['Zondag: de grote finale', 'Breng een bezoeker langs alle 3 stands naar de finish.'],
      extra: null,
      vehicle: 'de golfkar van de crew',
      cps: [
        [330, 240],
        [265, 520],
        [400, 840],
      ], // tested: route 1-2-3-stage possible with 2 loose blocks
    },
  ];
  {
    const F = LEVELS[0];
    for (const d of LEVELS.slice(1))
      for (const k of ['gate', 'gates', 'stage', 'obst', 'mud', 'path', 'gen', 'fuse', 'cable', 'spots', 'mags'])
        if (!(k in d)) d[k] = F[k];
  }
  // Stands (the checkpoints). fill (for the stats): 0 stands = leeg, 1-2 = halfvol, all 3 = vol.
  const R_CP = 42;
  // The four stands: key, (former meter name), colour, stand name, case (index in CASES). There are no festival meters any
  // more; the key and colour only identify the stand. Not white, grey or salmon: the camera would see those as blocks.
  const METERS = [
    ['onderhoud', 'Onderhoud', '#8C6BC8', 'Schoonmaak', 1], // last: the case of this stand (index in CASES)
    ['sfeer', 'Sfeer', '#E0337A', 'Bar', 0],
    ['veilig', 'Veiligheid', '#FFC94A', 'EHBO', 3],
    ['stroom', 'Elektriciteit', '#19B3A6', 'Stroomkast', 2],
  ];
  const MET = Object.fromEntries(METERS.map(([k, n, col, stand, cs]) => [k, { n, col, stand, cs }]));
  // Magnets do not catch visitors any more: they push them aside and send them another way (omleiden).
  const MAGNET = { push: 430, core: 24, hold: 1.4, fade: 0.8, down: 0 }; // hold/fade: s in range before it lets go
  let L = 0,
    LV,
    GATE,
    nextGate = null,
    STAGE,
    OBST,
    MUD,
    SPOTS,
    MAX_FENCES;
  let CPS = [],
    MAGS = [];
  function setLevel(i) {
    L = i;
    LV = LEVELS[i];
    CPS = LV.cps.map(([x, y], k) => ({ x, y, k, m: LV.st[k], flash: -9, r: R_CP }));
    MAGS = LV.mags.map(([x, y, r]) => ({ x, y, r }));
    GATE = LV.gate;
    STAGE = LV.stage;
    MAX_FENCES = LV.fences;
    MUD = LV.mud.map((m) => ({ ...m }));
    DARK = [];
    OBST = LV.obst.map((o) => ({ ...o, mover: o.mover ? { ...o.mover } : null }));
    SPOTS = Object.entries(LV.spots).map(([id, [x, y]]) => ({ id, x, y, ...SPOT_TXT[id] }));
  }
  let DARK = []; // power failure zones (weak Elektriciteit): dark, visitors walk slowly there
  setLevel(0);
  let CHOICES = [
    { t: 'De generator had geen brandstof meer', ok: false },
    { t: 'Een voertuig heeft de stroomkabel kapotgereden', ok: true },
    { t: 'De podiumlampen trokken te veel stroom', ok: false },
  ];

  let phase = 'attract',
    T = 0,
    phaseT = 0,
    people = [],
    fences = [],
    sel = null,
    drag = null,
    spawnT = 0,
    lastInput = -1e9;
  let stats,
    ptr = { x: W / 2, y: H / 2, in: false },
    hold = { x: 0, y: 0, t: 0, key: null },
    found,
    choiceShown,
    choiceRes,
    battery,
    banner = null;

  function reset() {
    pops = [];
    puffs = [];
    people = [];
    fences = [];
    sel = null;
    drag = null;
    spawnT = 0;
    found = {};
    choiceShown = false;
    choiceRes = null;
    battery = NIGHT_S;
    nightLen = NIGHT_S;
    finishAt = 0;
    stats = {
      arrived: 0,
      lost: 0,
      clues: 0,
      cause: false,
      score: 0,
      sent: 0,
      pts: 0,
      fill: [0, 0, 0],
      mag: 0,
      visits: 0,
    };
  }
  // ---- Version C (field test, 8 December 2026: worked best) ----
  // Every stand shows the name of its case, and a visitor that reaches a stand gets the short call of that case
  // ("Sendcloud: Boost!"). The other test versions (A, B, D, E) are gone.
  const CTA = 'C';
  // Every finished day is logged in this browser; press L to download the log as CSV.
  function logDay() {
    try {
      const log = JSON.parse(localStorage.getItem('fc_cta_log') || '[]');
      log.push({ tijd: new Date().toISOString(), versie: CTA, dag: LV.name, bezoekers: stats.sent,
        niveau: TIERS[tierOf(weekendSent + stats.sent)][1], podium: stats.arrived, verdwaald: stats.lost, stands: stats.visits });
      localStorage.setItem('fc_cta_log', JSON.stringify(log));
    } catch (e) {}
  }
  function downloadLog() {
    let log = [];
    try { log = JSON.parse(localStorage.getItem('fc_cta_log') || '[]'); } catch (e) {}
    const cols = ['tijd', 'versie', 'dag', 'bezoekers', 'niveau', 'podium', 'verdwaald', 'stands'];
    const csv = [cols.join(';')].concat(log.map((r) => cols.map((c) => String(r[c] ?? '').replace(/;/g, ',')).join(';'))).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'festivalcrew_cta_log.csv';
    a.click();
    say('Log gedownload', `${log.length} gespeelde dagen`, 2.4);
  }
  addEventListener('keydown', (e) => {
    if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) downloadLog();
  });
  let dayStats = null,
    weekendSent = 0, // visitors needed this weekend (fewer = better)
    dayLog = [],
    weekendStart = 0,
    prevVerdict = null,
    tip = null; // idle screen: the open '?' explanation
  let armed = false, // the current day counts (there was activity in it)
    dayStart = 0;
  const counting = () => phase === 'day' && armed;
  // One new problem per day. There are no festival meters any more (field test: players hardly looked at them), so
  // the problem is fixed per day: Zaterdag mud, Zondag a stronger magnet.
  const CONS = {
    modder: ['Modder', 'Er ligt modder op het terrein: bezoekers lopen daar langzaam.'],
    magneet: ['Drukte', 'De magneet duwt harder en verder.'],
  };
  const DAY_PROBLEM = [null, 'modder', 'magneet'];
  function consequence(day) {
    const k = DAY_PROBLEM[day];
    if (!k) return null;
    if (k === 'modder') {
      const [x, y] = freeSpot();
      MUD.push({ x, y, rx: 110, ry: 44 });
    }
    if (k === 'magneet') MAGS.forEach((m) => (m.r = Math.round(m.r * 1.3)));
    return { k, t: CONS[k][0], s: CONS[k][1] };
  }
  function go(p, lvl) {
    const from = phase;
    phase = p;
    phaseT = 0;
    tip = null;
    if (p === 'day') {
      const newWeekend = from === 'attract' || from === 'end';
      if (newWeekend) {
        resetCases();
        weekendStart = T;
        weekendSent = 0;
        dayLog = [];
        prevVerdict = null;
      }
      const day = lvl ?? (newWeekend ? 0 : L);
      LV = LEVELS[day];
      setLevel(day);
      reset();
      pickGate();
      if (LV.extra) applyMod(LV.extra);
      const cons = consequence(day); // one new problem per day (Zaterdag, Zondag)
      dayStart = T;
      armed = newWeekend; // Vrijdag starts by a block or tap (that is activity); later days must be started again
      if (newWeekend) lastInput = T;
      const [t, sub] = LV.story;
      say(
        prevVerdict ? `${prevVerdict} · ${t}` : t,
          (cons ? `${cons.t}: ${cons.s.charAt(0).toLowerCase() + cons.s.slice(1)} ` : '') +
          sub +
          (armed ? '' : TOUCH_FENCES ? ' Tik om verder te spelen.' : ' Verleg een blok om verder te spelen.'),
        cons ? 7 : 3.6,
      );
    }
    if (p === 'attract') {
      resetCases();
      setLevel(0);
      reset();
    }
  }

  let finishAt = 0,
    cause = 'voertuig',
    nightLen = 40;
  function resetCases() {
    usedCases = new Set();
    casePopAt = {};
    caseNext = (Math.random() * CASES.length) | 0;
  }
  function pathPoint(t) {
    const P = LV.path,
      seg = [];
    let tot = 0;
    for (let i = 1; i < P.length; i++) {
      const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      seg.push(d);
      tot += d;
    }
    let r = t * tot;
    for (let i = 0; i < seg.length; i++) {
      if (r <= seg[i]) {
        const k = r / seg[i];
        return [P[i][0] + (P[i + 1][0] - P[i][0]) * k, P[i][1] + (P[i + 1][1] - P[i][1]) * k];
      }
      r -= seg[i];
    }
    return P[P.length - 1];
  }
  function freeSpot() {
    for (let k = 0; k < 30; k++) {
      const [px, py] = pathPoint(0.3 + Math.random() * 0.45),
        x = Math.max(90, Math.min(W - 90, px + (Math.random() - 0.5) * 160)),
        y = py + (Math.random() - 0.5) * 60;
      if (
        OBST.every((o) => Math.hypot(o.x - x, o.y - y) > o.hw + 80) &&
        CPS.every((c) => Math.hypot(c.x - x, c.y - y) > c.r + 90) &&
        MAGS.every((m) => Math.hypot(m.x - x, m.y - y) > m.r * 0.6 + 60) &&
        y < STAGE.y - 70 &&
        y > 230
      )
        return [x, y];
    }
    // no free spot near the route: search the whole field, keeping clear of obstacles, checkpoints and magnets
    let best = pathPoint(0.5), bestD = -1;
    for (let k = 0; k < 200; k++) {
      const x = 90 + Math.random() * (W - 180), y = 240 + Math.random() * (STAGE.y - 320);
      const d = Math.min(
        ...OBST.map((o) => Math.hypot(o.x - x, o.y - y) - o.hw),
        ...CPS.map((c) => Math.hypot(c.x - x, c.y - y) - c.r),
        ...MAGS.map((m) => Math.hypot(m.x - x, m.y - y) - m.r * 0.6),
      );
      if (d > bestD) { bestD = d; best = [x, y]; }
    }
    return best;
  }
  function applyMod(m) {
    if (!m) return;
    const [x, y] = freeSpot();
    if (m === 'mud') MUD.push({ x, y, rx: 100, ry: 40 });
    if (m === 'bar') OBST.push({ n: 'Bar 2', x, y, hw: 58, hh: 36, a: 0, col: '#F26B3A' });
    if (m === 'queue')
      OBST.push({ n: 'Rij', x, y, hw: 80, hh: 15, a: (Math.random() - 0.5) * 0.6, col: '#C7517A' });
    if (m === 'agg') OBST.push({ n: 'Aggregaat', x, y, hw: 46, hh: 30, a: 0, col: '#3A4A8C' }); // not grey: the camera reads grey as a block
    if (m === 'dixi') OBST.push({ n: 'Dixi’s', x, y, hw: 40, hh: 32, a: 0, col: '#3EA06B' });
    if (m === 'fence') MAX_FENCES++;
    if (m === 'crowd') {
      const cw = STAGE.w * 0.4;
      OBST.push({
        n: 'Publiek',
        x: STAGE.x + cw / 2 + 6,
        y: STAGE.y - 16,
        hw: cw / 2,
        hh: 16,
        a: 0,
        col: '#8C6BC8',
      });
    }
    if (m === 'cart') {
      const c = OBST.find((o) => o.mover);
      if (c) c.mover.v *= 1.4;
      else
        OBST.push({
          n: 'Golfkar',
          x,
          y,
          hw: 46,
          hh: 26,
          a: 0,
          col: '#FFD34D',
          mover: { x0: 110, x1: 680, v: 130 },
        });
    }
  }
  // ---- Night: clues and answers follow from the cause ----
  const CAUSES = {
    voertuig: {
      a: 'Een voertuig heeft de stroomkabel kapotgereden',
      c: [
        ['Bandensporen over de kabelgoot', 'Hier is een zwaar voertuig overheen gereden.'],
        ['Kabel met kapotte isolatie', 'Het koper ligt bloot. Daar kan kortsluiting ontstaan.'],
        ['Zekering is doorgeslagen', 'In de verdeelkast naast het podium.'],
      ],
      ex: () =>
        `${LV.vehicle[0].toUpperCase() + LV.vehicle.slice(1)} reed over de stroomkabel, de kabel raakte beschadigd en de zekering sloeg door.`,
    },
    golfkar: {
      a: 'Een voertuig heeft de stroomkabel kapotgereden',
      c: [
        ['Bandensporen van de golfkar', 'Ze lopen dwars over de kabelgoot.'],
        ['Kabel met kapotte isolatie', 'Het koper ligt bloot. Daar kan kortsluiting ontstaan.'],
        ['Zekering is doorgeslagen', 'In de verdeelkast naast het podium.'],
      ],
      ex: () =>
        'De golfkar die je voor de bevoorrading inzette, reed steeds over de stroomkabel. De kabel raakte beschadigd en de zekering sloeg door.',
    },
    aggregaat: {
      a: 'Het extra aggregaat was verkeerd aangesloten',
      c: [
        ['Verlengkabel van het extra aggregaat', 'Die loopt dwars over de kabelgoot.'],
        ['Aggregaat en net aan elkaar gekoppeld', 'Twee stroombronnen op één groep: dat gaat mis.'],
        ['Zekering is doorgeslagen', 'In de verdeelkast naast het podium.'],
      ],
      ex: () =>
        'Het extra aggregaat voor de foodtruck was aan het net gekoppeld. Twee stroombronnen op één groep lieten de zekering doorslaan.',
    },
    lampen: {
      a: 'De extra lampen trokken te veel stroom',
      c: [
        ['Extra lampen op dezelfde groep', 'Alles hangt aan één stroomkabel.'],
        ['Kabel is heet geworden', 'De isolatie is zacht en verkleurd.'],
        ['Zekering is doorgeslagen', 'In de verdeelkast naast het podium.'],
      ],
      ex: () =>
        'De extra lampen voor de lichtshow hingen op dezelfde groep. De kabel raakte overbelast en de zekering sloeg door.',
    },
    regen: {
      a: 'Regenwater liep in de kabelverbinding',
      c: [
        ['Plassen water in de kabelgoot', 'Het water staat tot aan de verbinding.'],
        ['Kabelverbinding onder water', 'De koppeling is niet waterdicht.'],
        ['Aardlekschakelaar is uitgeslagen', 'In de verdeelkast naast het podium.'],
      ],
      ex: () => 'Door de regenbui liep water in de kabelverbinding. De aardlekschakelaar sloeg uit.',
    },
  };
  function buildNight() {
    const C0 = CAUSES[cause],
      ids = ['sporen', 'kabel', 'zekering'];
    SPOTS = SPOTS.map((s) => {
      const k = ids.indexOf(s.id);
      if (k >= 0) return { ...s, clue: true, t: C0.c[k][0], s: C0.c[k][1] };
      if (s.id === 'lampen')
        return {
          ...s,
          clue: false,
          ...(cause === 'lampen'
            ? { t: 'Geen bandensporen op de kabelgoot', s: 'Hier is niemand overheen gereden.' }
            : { t: 'Podiumlampen op normale stand', s: 'Niet meer stroom dan gisteren.' }),
        };
      return { ...s, clue: false };
    });
    const others = [
      ...new Set(
        Object.values(CAUSES)
          .map((c) => c.a)
          .concat('De generator had geen brandstof meer'),
      ),
    ]
      .filter((a) => a !== C0.a)
      .sort(() => Math.random() - 0.5)
      .slice(0, 2);
    CHOICES = [{ t: C0.a, ok: true }, ...others.map((t) => ({ t, ok: false }))].sort(
      () => Math.random() - 0.5,
    );
    nightLen = 40;
    battery = nightLen;
  }
  function say(t, s, dur = 2.6) {
    banner = { t, s, until: T + dur };
  }

  // ---- People ----
  // No white or grey surfaces on the field: the camera reads white and grey as blocks (fences, golf cart and side walls are coloured).
  const SHIRTS = ['#E0337A', '#19B3A6', '#FFC94A', '#3E8ED0', '#F26B3A', '#8C6BC8', '#7BD389'];
  // One person at a time, quickly after each other (like People Manager): every visitor gets a name and their own feedback
  const NAMES = [
    'Sam',
    'Noor',
    'Daan',
    'Lotte',
    'Milan',
    'Fenna',
    'Jesse',
    'Zoë',
    'Bram',
    'Sara',
    'Luuk',
    'Iris',
    'Thijs',
    'Yara',
    'Ruben',
    'Lina',
    'Mees',
    'Julia',
    'Finn',
    'Eva',
    'Stijn',
    'Nina',
    'Teun',
    'Femke',
    'Joep',
    'Roos',
    'Gijs',
    'Anouk',
    'Koen',
    'Maud',
  ];
  let nameI = 0,
    pops = [],
    puffs = []; // a stuck visitor leaves the field: a small puff instead of a message
  function pop(x, y, t, col) {
    pops.push({ x: Math.max(80, Math.min(W - 80, x)), y, t, col, at: T });
  }
  function pickGate() {
    nextGate = LV.gates[(Math.random() * LV.gates.length) | 0];
  }
  function spawn(auto) {
    const gx = auto ? LV.gates[(Math.random() * LV.gates.length) | 0] : (nextGate ?? GATE.x);
    if (!auto) pickGate();
    people.push({
      x: auto ? gx + (Math.random() - 0.5) * 8 : gx,
      y: GATE.y + 20,
      vx: auto ? (Math.random() - 0.5) * 180 : 0,
      vy: 90,
      wob: 0,
      col: SHIRTS[(Math.random() * SHIRTS.length) | 0],
      name: NAMES[nameI++ % NAMES.length],
      taken: new Set(),
      order: [], // stands in the order this visitor reached them
      ph: Math.random() * 6,
      sp: auto ? 92 + Math.random() * 34 : 400,
      slide: null,
      slideT: 0,
      st: 'walk',
      auto,
      stuckT: 0,
      born: T,
    });
  }
  const SIDE_WALLS = [
    { x: 9, y: H / 2 + 40, hw: 9, hh: H / 2, a: 0, wall: 1 },
    { x: W - 9, y: H / 2 + 40, hw: 9, hh: H / 2, a: 0, wall: 1 },
  ]; // walls along both sides of the terrain
  const rectsAll = () =>
    OBST.concat(
      SIDE_WALLS,
      fences.map((f) => ({ ...f, hh: f.hh })),
      camWalls(),
    );
  function collide(p) {
    const r = 9;
    for (const o of rectsAll()) {
      const cs = Math.cos(o.a),
        sn = Math.sin(o.a),
        dx = p.x - o.x,
        dy = p.y - o.y;
      let lx = dx * cs + dy * sn,
        ly = -dx * sn + dy * cs;
      const px = o.hw + r - Math.abs(lx),
        py = o.hh + r - Math.abs(ly);
      if (px <= 0 || py <= 0) continue;
      let nx, ny;
      if (px < py) {
        lx += Math.sign(lx || 1) * px;
        nx = Math.sign(lx || 1);
        ny = 0;
      } else {
        ly += Math.sign(ly || 1) * py;
        nx = 0;
        ny = Math.sign(ly || 1);
      }
      p.x = o.x + lx * cs - ly * sn;
      p.y = o.y + lx * sn + ly * cs;
      const wx = nx * cs - ny * sn,
        wy = nx * sn + ny * cs,
        vn = p.vx * wx + p.vy * wy;
      p.hitN = [wx, wy]; // last wall/fence touched (the magnet must not push the visitor back into it)
      p.hitT = T;
      if (vn < 0) {
        const e = 1.7; // 1 + bounciness: .7 of the speed comes back, the same for everyone p.vx-=e*vn*wx; p.vy-=e*vn*wy; // 1 + bounciness: .45-.95 of the speed comes back
        if (vn < -40) {
          p.bounceT = 0.4;
          p.hop = 0.3;
        }
      } // a real bounce: fly back for a moment and hop
      if (o.mover) {
        p.vx += o.mover.v * 0.9;
        p.x += o.mover.v * 0.02;
      } // a driving golf cart pushes people along
      // walk along the obstacle: pick the side the person was already heading to
      let tx = -wy,
        ty = wx;
      if (tx * p.vx + ty * p.vy < 0 || (Math.abs(tx * p.vx + ty * p.vy) < 5 && tx < 0)) {
        tx = -tx;
        ty = -ty;
      }
      if (ty < -0.2) {
        tx = -tx;
        ty = -ty;
      } // never prefer walking back up
      p.slide = [tx, ty];
      p.slideT = 0.45;
    }
  }
  // Idle screen: visitors follow a fixed route around the obstacles (Vrijdag layout), so nobody gets stuck or piles up
  const IDLE_ROUTE = [
    [396, 150],
    [285, 250],
    [275, 560],
    [75, 640],
    [90, 960],
    [130, 1040],
  ];
  function walkRoute(p, dt) {
    p.ph += dt * 9;
    if (p.wi == null) {
      p.wi = 1;
      p.off = (Math.random() - 0.5) * 26;
    }
    const [tx0, ty] = IDLE_ROUTE[p.wi],
      tx = tx0 + p.off,
      dx = tx - p.x,
      dy = ty - p.y,
      d = Math.hypot(dx, dy),
      sp = p.sp;
    p.vx += ((dx / (d || 1)) * sp - p.vx) * Math.min(1, dt * 4);
    p.vy += ((dy / (d || 1)) * sp - p.vy) * Math.min(1, dt * 4);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (d < 16) {
      p.wi++;
      if (p.wi >= IDLE_ROUTE.length) {
        p.st = 'in';
        p.stand = [
          STAGE.x + 30 + Math.random() * (STAGE.w - 60),
          STAGE.y + 40 + Math.random() * (STAGE.h - 70),
        ];
      }
    }
  }
  const fillOf = (p) => (!p.taken || !p.taken.size ? 0 : p.taken.size >= 3 ? 2 : 1);
  function stepPeople(dt) {
    for (const p of people) {
      if (p.st !== 'walk') continue;
      if (p.auto) {
        walkRoute(p, dt);
        continue;
      }
      p.ph += dt * 9;
      if (p.sparkT > 0) p.sparkT -= dt;
      if (p.checkT > 0) {
        // Midpoint Brabant: checked for a moment, standing still
        p.checkT -= dt;
        continue;
      }
      if (p.boostT > 0) p.boostT -= dt;
      if (p.windT > 0) p.windT -= dt;
      let dx = 0,
        dy = 1;
      /* straight on: every visitor walks and bounces the same way */ if (p.slideT > 0) {
        p.slideT -= dt;
        const k = 1.4;
        dx += p.slide[0] * k;
        dy += p.slide[1] * k;
      }
      if (p.auto) {
        const tx = STAGE.x + STAGE.w / 2 - p.x;
        dx += Math.max(-1, Math.min(1, tx / 200)) * 0.8;
      } // attract: they walk to the stage by themselves
      const inMud = MUD.concat(DARK).some((m) => ((p.x - m.x) / m.rx) ** 2 + ((p.y - m.y) / m.ry) ** 2 < 1),
        l = Math.hypot(dx, dy) || 1,
        sp = p.sp * (inMud ? 0.4 : 1) * (p.boostT > 0 ? 1.2 : 1) * (p.windT > 0 ? 1.3 : 1); // Sendcloud: boost, Windpark: tailwind
      p.vx += ((dx / l) * sp - p.vx) * Math.min(1, dt * (p.bounceT > 0 ? 0.5 : 2.2));
      p.vy += ((dy / l) * sp - p.vy) * Math.min(1, dt * (p.bounceT > 0 ? 0.5 : 2.2));
      if (p.bounceT > 0) p.bounceT -= dt;
      if (p.hop > 0) p.hop -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      collide(p);
      for (const m of MAGS) {
        // redirect: within range the magnet pushes the visitor sideways and away from its core, so they walk off
        // in another direction. Nobody is caught; they just end up somewhere else on the field.
        const mx = p.x - m.x,
          my = p.y - m.y,
          d = Math.hypot(mx, my) || 1;
        if (d > m.r) {
          if (p.magM === m) p.magM = null;
          continue;
        }
        if (p.magM !== m) {
          p.magM = m;
          p.magTime = 0;
          p.magSide = mx < 0 ? -1 : 1; // pushed out on the side they come in
          if (!p.auto && counting()) stats.mag++; // no message: the field test showed it was mostly noise
        }
        // The magnet lets go after MAGNET.hold s in its range, so it can never hold a visitor against a fence
        p.magTime += dt;
        const hold = Math.max(0, Math.min(1, 1 - (p.magTime - MAGNET.hold) / MAGNET.fade));
        if (hold <= 0) continue;
        const kk = 1 - d / m.r,
          v = MAGNET.push * kk * dt * hold;
        let ux = p.magSide + (mx / d) * 0.6,
          uy = (my / d) * 0.6 + MAGNET.down; // down > 0 would also nudge towards the stage
        // just bounced off a fence or wall: never push back into it. Push along it instead, and if the sideways push
        // pointed into it, turn the sideways push around for the rest of this magnet.
        if (p.hitN && T - p.hitT < 0.2) {
          const [nx, ny] = p.hitN,
            into = ux * nx + uy * ny;
          if (into < 0) {
            ux -= into * nx;
            uy -= into * ny;
          }
          if (p.magSide * nx < -0.3) p.magSide = -p.magSide;
        }
        p.x += ux * v;
        p.y += uy * v;
        p.slide = [p.magSide, 0.35];
        p.slideT = 0.35 * hold;
        collide(p); // a push never leaves a visitor inside a fence
      }
      // Stands only react while a day really counts: on the idle screen (and while a day waits for a block) visitors
      // walk past them without anything happening, so nothing lights up that could look like play or a block.
      for (const c of counting() ? CPS : []) {
        if (p.taken.has(c.k)) continue;
        if (Math.abs(p.x - c.x) < c.r + 10 && Math.abs(p.y - c.y) < c.r + 10) {
          p.taken.add(c.k);
          p.order.push(c.k);
          c.flash = T;
          // the case effect of this stand (Bar: Sendcloud, Schoonmaak: Alpheios, Stroomkast: Windpark, EHBO: Midpoint)
          const fx = CASES[MET[c.m].cs].fx;
          if (fx === 'boost') p.boostT = 1.5;
          if (fx === 'wind') p.windT = 1.0;
          if (fx === 'check') p.checkT = 0.6;
          if (fx === 'clean') p.sparkT = 0.8;
          if (!p.auto && counting()) {
            // version C: the stand reached (with its number in this visitor's order) and the call of its case
            stats.visits++;
            const cs = CASES[MET[c.m].cs];
            usedCases.add(MET[c.m].cs);
            pop(c.x, c.y - c.r - 34, `✓ ${p.order.length}/3 · ${cs.n}: ${cs.w}`, MET[c.m].col);
          }
        }
      }
      if (p.x < 20) {
        p.x = 20;
        p.vx = Math.abs(p.vx) * 0.5;
      }
      if (p.x > W - 20) {
        p.x = W - 20;
        p.vx = -Math.abs(p.vx) * 0.5;
      } // safety behind the side walls
      if (Math.hypot(p.vx, p.vy) < 18) {
        p.stuckT += dt;
        if (p.stuckT > 1.2) {
          const sx = p.slide ? Math.sign(p.slide[0]) || 1 : p.x < W / 2 ? 1 : -1;
          p.vx += sx * 160;
          p.vy += 60;
          p.stuckT = 0; /* stuck: push on along the obstacle, always the same way */
        }
      } else p.stuckT = 0;
      if (p.x > STAGE.x && p.x < STAGE.x + STAGE.w && p.y > STAGE.y + 10) {
        p.st = 'in';
        p.stand = [
          STAGE.x + 30 + Math.random() * (STAGE.w - 60),
          STAGE.y + 40 + Math.random() * (STAGE.h - 70),
        ];
        if (!p.auto && counting()) {
          const st = fillOf(p);
          stats.arrived++;
          stats.fill[st]++;
          pop(
            p.stand[0],
            STAGE.y - 14,
            st === 2 ? `🏁 ${p.name}: alle 3 stands en de finish!` : `${p.name} is bij de finish, maar mist ${3 - p.taken.size} stand${3 - p.taken.size > 1 ? 's' : ''}`,
            st === 2 ? C.sun : '#FF8A7A',
          );
        }
      } else if (p.y > H + 20) {
        p.st = 'gone';
        if (!p.auto && counting()) stats.lost++; // counted, but no message (field test: too many messages)
      }
    }
    people = people.filter((p) => p.st !== 'gone');
    const onStage = people.filter((p) => p.st === 'in');
    if (onStage.length > 70) people.splice(people.indexOf(onStage[0]), 1); // keep the crowd on stage bounded
  }

  // ---- Input: fences in the day, flashlight at night ----
  const toC = (e) => {
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  const handle = (f) => {
    const d = f.hw + 38;
    return [f.x + Math.cos(f.a) * d, f.y + Math.sin(f.a) * d];
  };
  const delHandle = (f) => {
    const d = f.hw + 38;
    return [f.x - Math.cos(f.a) * d, f.y - Math.sin(f.a) * d];
  }; // ✕ at the other end
  function hitFence(x, y) {
    if (sel) {
      const [hx, hy] = handle(sel);
      if (Math.hypot(x - hx, y - hy) < (TOUCH ? 52 : 30)) return { f: sel, rot: true };
      const [dx0, dy0] = delHandle(sel);
      if (Math.hypot(x - dx0, y - dy0) < (TOUCH ? 52 : 30)) return { f: sel, del: true };
    }
    for (const f of [...fences].reverse()) {
      const cs = Math.cos(f.a),
        sn = Math.sin(f.a),
        dx = x - f.x,
        dy = y - f.y;
      if (Math.abs(dx * cs + dy * sn) < f.hw + 10 && Math.abs(-dx * sn + dy * cs) < f.hh + 18) return { f };
    }
    return null;
  }
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    lastInput = T;
    const [x, y] = toC(e);
    ptr = { x, y, in: true };
    if (phase === 'attract') {
      // idle: a '?' opens a short explanation; tapping elsewhere closes it
      const i = tipAt(x, y);
      if (i >= 0) {
        tip = tip && tip.i === i ? null : { i, at: T };
        return;
      }
      if (tip) {
        tip = null;
        return;
      }
      if (!TOUCH_FENCES) {
        say('Leg een blok op het veld', 'Dan gaan de poorten open', 2.2);
        return;
      }
      go('day'); // touch version: the first fence starts the festival
    }
    if (phase === 'end') {
      if (phaseT > 2) go('attract');
      return;
    }
    if (phase !== 'day') return;
    if (!TOUCH_FENCES) return; // fences are the paper blocks; touching the field (e.g. while placing a block) does nothing
    if (e.button === 2) {
      const h = hitFence(x, y);
      if (h) {
        fences = fences.filter((f) => f !== h.f);
        sel = null;
      }
      return;
    }
    const h = hitFence(x, y);
    if (h && h.del) {
      fences = fences.filter((f) => f !== h.f);
      sel = null;
      return;
    } // ✕: remove this fence
    if (h) {
      sel = h.f;
      drag = { f: h.f, rot: !!h.rot, dx: x - h.f.x, dy: y - h.f.y };
    } else if (y > 150) {
      // no limit on the number of fences (the camera has no limit on blocks either)
      const f = { x, y, hw: 70, hh: 12, a: 0, born: T };
      fences.push(f);
      sel = f;
      drag = { f, dx: 0, dy: 0 };
    }
    try {
      cv.setPointerCapture(e.pointerId);
    } catch (_) {}
  });
  cv.addEventListener('pointermove', (e) => {
    const [x, y] = toC(e);
    ptr = { x, y, in: true };
    if (phase === 'night') lastInput = T;
    if (!drag) {
      if (phase === 'day') {
        const h = hitFence(x, y);
        cv.style.cursor = h ? (h.rot ? 'alias' : 'grab') : 'crosshair';
      } else cv.style.cursor = phase === 'night' ? 'none' : 'pointer';
      return;
    }
    lastInput = T;
    const f = drag.f;
    if (drag.rot) f.a = Math.atan2(y - f.y, x - f.x);
    else {
      f.x = x - drag.dx;
      f.y = y - drag.dy;
      f.out = x < -10 || x > W + 10 || y < 120 || y > H + 10;
    }
  });
  const endDrag = () => {
    if (drag && drag.f.out) {
      fences = fences.filter((f) => f !== drag.f);
      sel = null;
    }
    drag = null;
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('pointerleave', () => {
    if (!drag) ptr.in = false;
  });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener(
    'wheel',
    (e) => {
      if (phase !== 'day') return;
      const h = hitFence(...toC(e));
      if (!h) return;
      e.preventDefault();
      lastInput = T;
      sel = h.f;
      h.f.a += (Math.sign(e.deltaY) * Math.PI) / 12;
    },
    { passive: false },
  );

  // ---- Phases ----
  function moveMovers(dt) {
    for (const o of OBST) {
      const m = o.mover;
      if (!m) continue;
      o.x += m.v * dt;
      if (o.x > m.x1) {
        o.x = m.x1;
        m.v = -Math.abs(m.v);
      }
      if (o.x < m.x0) {
        o.x = m.x0;
        m.v = Math.abs(m.v);
      }
    }
  }
  // stuck: hardly moved for STUCK_S seconds -> the visitor gets lost and leaves the field (counts as lost),
  // so stuck visitors never pile up
  function unstick() {
    for (const walking of people) {
      if (walking.auto || walking.st !== 'walk') continue;
      if (!walking.anc || Math.hypot(walking.x - walking.anc[0], walking.y - walking.anc[1]) > 80)
        walking.anc = [walking.x, walking.y, T];
      else if (T - walking.anc[2] > STUCK_S) {
        walking.st = 'gone';
        if (counting()) stats.lost++; // no message: a small puff shows where the visitor left
        puffs.push({ x: walking.x, y: walking.y, at: T });
      }
    }
    people = people.filter((p) => p.st !== 'gone');
  }
  function update(dt) {
    T += dt;
    phaseT += dt;
    if (phase === 'attract' || phase === 'day' || phase === 'dusk')
      moveMovers(phase === 'dusk' ? dt * 0.5 : dt);
    if (phase === 'day') {
      if (!armed && lastInput > dayStart) {
        armed = true; // activity in this day: from now on it counts
        people = people.filter((q) => q.st !== 'walk');
        spawnT = 0.6;
      }
      if (!armed && T - dayStart > WAIT_S) go('attract'); // nobody continued: back to idle, nothing more is booked
      else if (armed && T - lastInput > DAY_IDLE_S) go('attract'); // player gone during the day
    }
    if (phase === 'end') {
      stepPeople(dt);
      if (phaseT > END_S()) go('attract');
    }
    if (phase === 'attract') {
      // idle = the real game (Vrijdag): real visitors from the entrance, stands, magnet and all. Nothing is counted:
      // no points, no results, until a block is placed. Without fences they get lost, which invites to help.
      if (tip && T - tip.at > 8) tip = null;
      spawnT -= dt;
      if (spawnT <= 0) {
        spawn(false);
        spawnT = NEXT_PAUSE + 1;
      }
      unstick();
      stepPeople(dt);
    }
    if (phase === 'day') {
      unstick();
      const anyWalking = people.some((p) => !p.auto && p.st === 'walk');
      if (!armed) {
        // waiting for activity: visitors keep walking (like the idle screen) but nothing is counted or sent
        spawnT -= dt;
        if (spawnT <= 0) {
          spawn(false);
          spawnT = NEXT_PAUSE + 1;
        }
      } else if (stats.fill[2] >= 1) {
        // the day is complete as soon as ONE visitor went past all 3 stands and reached the finish
        if (!finishAt) finishAt = T + 1.4;
        else if (T >= finishAt) finish();
      } else {
        // until then visitors keep coming, one every NEXT_PAUSE seconds
        // a new visitor every NEXT_PAUSE seconds, also while the previous one is still walking
        spawnT -= dt;
        if (spawnT <= 0 && phaseT > 1) {
          spawn(false);
          stats.sent++;
          spawnT = NEXT_PAUSE;
        }
      }
      stepPeople(dt);
    }
    if (phase === 'dusk') {
      stepPeople(dt * 0.5);
      if (phaseT > 2.4 && !banner.stroom) {
        say('Stroomstoring!', 'Pak de zaklamp en zoek uit wat er misging', 3.2);
        banner.stroom = 1;
      }
      if (phaseT > 4.2) {
        for (const p of people) if (p.st === 'walk') p.st = 'frozen';
        buildNight();
        go('night');
        lastInput = T;
      }
    }
    if (phase === 'night') {
      battery = Math.max(0, nightLen - phaseT);
      // hold the light still to inspect
      const key = nightTarget();
      if (key && key === hold.key && Math.hypot(ptr.x - hold.x, ptr.y - hold.y) < 28) hold.t += dt;
      else hold = { x: ptr.x, y: ptr.y, t: 0, key };
      if (key && hold.t >= 1) {
        hold.t = -99;
        act(key);
      }
      if (!choiceShown && (Object.keys(found).length >= 3 || phaseT > nightLen * 0.6)) {
        choiceShown = true;
        say('Wat is de oorzaak?', 'Houd het licht op het antwoord', 2.4);
      }
      if (battery <= 0 && !choiceRes) {
        choiceRes = { ok: false, none: true };
        finish();
      }
    }
  }
  function nightTarget() {
    if (!ptr.in) return null;
    if (choiceShown && !choiceRes) {
      const i = choiceAt(ptr.x, ptr.y);
      if (i >= 0) return 'c' + i;
    }
    for (const s of SPOTS) if (!found[s.id] && Math.hypot(ptr.x - s.x, ptr.y - s.y) < 46) return 's' + s.id;
    return null;
  }
  function act(key) {
    if (key[0] === 's') {
      const s = SPOTS.find((q) => q.id === key.slice(1));
      found[s.id] = T;
      if (s.clue) stats.clues++;
      say(s.t, s.s, 2.6);
    } else {
      const c = CHOICES[+key.slice(1)];
      choiceRes = { ok: c.ok, i: +key.slice(1) };
      stats.cause = c.ok;
      finish();
    }
  }
  const END_S = () => 14; // end screen after Zondag
  let lastResult = null;
  try {
    lastResult = JSON.parse(localStorage.getItem('fc_last') || 'null');
  } catch (e) {}
  // Feedback after a day: how many visitors were needed before one went past all 3 stands to the finish.
  // A new visitor comes every NEXT_PAUSE (2) s, also while you are still building, so the count rises by itself.
  // Limits from the field test (8 December 2026): the design goal was at most 8 visitors a day, and with version C
  // players needed 15 on average. Goed: at most GOOD_MAX (8) · Matig: up to OK_MAX (15) · Kan beter: more.
  const GOOD_MAX = 8,
    OK_MAX = 15;
  function verdict(r) {
    const n = r.sent || 0;
    if (n <= GOOD_MAX) return { k: 'goed', t: 'Goed gedaan', tip: `Gelukt met ${n} bezoeker${n > 1 ? 's' : ''}!`, col: '#2E9E5B' };
    if (n <= OK_MAX) return { k: 'matig', t: 'Matig', tip: `Gelukt met ${n} bezoekers. Bouw je route eerst af, dan lukt het sneller.`, col: '#D99A1E' };
    return { k: 'beter', t: 'Kan beter', tip: `Pas na ${n} bezoekers. Leid de route langs alle 3 stands voordat er veel bezoekers zijn.`, col: C.red };
  }
  function finish() {
    logDay();
    lastResult = {
      day: LV.name,
      sent: stats.sent,
      arrived: stats.arrived,
      lost: stats.lost,
      fill: [...stats.fill],
      mag: stats.mag,
    };
    weekendSent += stats.sent;
    dayLog.push({ day: LV.name, sent: stats.sent, vd: verdict(lastResult) });
    try {
      localStorage.setItem('fc_last', JSON.stringify(lastResult));
    } catch (e) {}
    dayStats = { ...stats, cpf: CPS.map((c) => c.flash > 0) }; // for tests (window.__fc.sim)
    const vd = verdict(lastResult);
    prevVerdict = `${LV.name}: ${vd.t}`;
    // no screen in between: straight on to the next day; after Sunday the festival is done
    if (L < LEVELS.length - 1) go('day', L + 1);
    else go('end');
  }
  const CH_Y = [650, 750, 850];
  function choiceAt(x, y) {
    for (let i = 0; i < 3; i++) if (x > 96 && x < W - 96 && Math.abs(y - CH_Y[i]) < 46) return i;
    return -1;
  }

  // ---- Drawing ----
  function rr(x, y, w, h, r) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  }
  let UI = 1;
  const TOUCH = matchMedia('(pointer: coarse)').matches; // UI: text scale for small screens
  function updUI() {
    const w = cv.getBoundingClientRect().width || W;
    UI = Math.max(1, Math.min(1.45, 560 / w));
  }
  addEventListener('resize', updUI);
  updUI();
  function text(t, x, y, size, col, w = 700, align = 'center', maxw = 0) {
    size *= UI;
    g.font = `${w} ${size}px ${FONT}`;
    if (maxw) {
      const mw = g.measureText(t).width;
      if (mw > maxw) {
        size *= maxw / mw;
        g.font = `${w} ${size}px ${FONT}`;
      }
    }
    g.fillStyle = col;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(t, x, y);
  }
  // lines(): the wrapped lines of t at this size, for boxes that size themselves to their text
  function lines(t, max, size, w = 500) {
    g.font = `${w} ${size * UI}px ${FONT}`;
    const out = [];
    let line = '';
    for (const wd of String(t).split(' ')) {
      const tst = line ? line + ' ' + wd : wd;
      if (g.measureText(tst).width > max && line) {
        out.push(line);
        line = wd;
      } else line = tst;
    }
    if (line) out.push(line);
    return out;
  }
  function wrap(t, x, y, max, size, col, w = 500, lh = 1.25) {
    g.font = `${w} ${size * UI}px ${FONT}`;
    const words = t.split(' ');
    let line = '',
      yy = y;
    for (const wd of words) {
      const tst = line ? line + ' ' + wd : wd;
      if (g.measureText(tst).width > max && line) {
        text(line, x, yy, size, col, w);
        line = wd;
        yy += size * UI * lh;
      } else line = tst;
    }
    text(line, x, yy, size, col, w);
  }
  // ---- Taller assets (field test: checkpoints and obstacles had to stand out more) ----
  // Everything keeps its footprint on the ground (that is where visitors bump into it); the asset is drawn upwards from
  // it, with darker side walls and a lit top, so it reads as a real object. Dark sides only: no white or grey.
  const shade = (hex, k) => {
    const n = parseInt(hex.slice(1), 16),
      f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };
  const HEIGHT = { Foodtruck: 30, Toiletten: 34, Merch: 26, Hek: 14, Rij: 12, 'Bar 2': 26, Aggregaat: 22, 'Dixi’s': 30, Publiek: 12 };
  // 3D models of the fixed obstacles (src/game/obstacle_sprites.js, rendered with three.js in the game's own projection).
  // Only used when the obstacle has exactly the footprint the model was rendered for; otherwise the drawn block below.
  // A dark outline and the name label keep them readable as obstacles. LABEL_Y: roof height and label offset.
  const OBST_SPRITES = {};
  if (window.FC_OBST_SPRITES)
    for (const [n, sp] of Object.entries(window.FC_OBST_SPRITES)) {
      const img = new Image();
      img.src = sp.src;
      OBST_SPRITES[n] = { ...sp, img };
    }
  const OBST_REF = { Foodtruck: [110, 46, 0], Hek: [115, 9, 0.22], Toiletten: [62, 74, 0], Merch: [60, 42, 0] };
  const LABEL_Y = { Foodtruck: [45, (o) => o.hh / 3], Toiletten: [49, (o) => o.hh / 2 - 4], Merch: [40, () => 4] };
  function drawObstacleSprite(o) {
    const sp = OBST_SPRITES[o.n], ref = OBST_REF[o.n];
    if (!sp || !ref || !sp.img.complete || !sp.img.naturalWidth) return false;
    if (Math.abs(o.hw - ref[0]) > 0.5 || Math.abs(o.hh - ref[1]) > 0.5 || Math.abs(o.a - ref[2]) > 0.01) return false;
    g.drawImage(sp.img, o.x - sp.ox, o.y - sp.oy, sp.w, sp.h);
    const L = LABEL_Y[o.n];
    if (L && o.hh > 12) {
      const lw = Math.min(o.hw - 8, 58), ty = o.y - L[0] + L[1](o);
      rr(o.x - lw, ty - 12, lw * 2, 24, 8);
      g.fillStyle = 'rgba(43,30,74,.62)';
      g.fill();
      text(o.n, o.x, ty + 1, 17, '#fff', 800, 'center', lw * 2 - 8);
    }
    return true;
  }
  function drawBlock3D(o) {
    if (drawObstacleSprite(o)) return;
    const h = HEIGHT[o.n] ?? (o.hh > 12 ? 24 : 12),
      rad = o.hh > 12 ? 10 : 4;
    const at = (dy, fn) => {
      g.save();
      g.translate(o.x, o.y + dy);
      g.rotate(o.a);
      fn();
      g.restore();
    };
    // ground shadow, falling to the lower right
    at(4, () => {
      g.fillStyle = 'rgba(0,0,0,.22)';
      rr(-o.hw + 8, -o.hh + 6, o.hw * 2 + 6, o.hh * 2, rad);
      g.fill();
    });
    // side walls: the footprint stacked upwards in a darker shade
    const side = shade(o.col, 0.62);
    for (let k = 0; k < h; k += 2)
      at(-k, () => {
        g.fillStyle = side;
        rr(-o.hw, -o.hh, o.hw * 2, o.hh * 2, rad);
        g.fill();
      });
    // the lit top, with a few details per object
    at(-h, () => {
      g.fillStyle = o.col;
      rr(-o.hw, -o.hh, o.hw * 2, o.hh * 2, rad);
      g.fill();
      g.strokeStyle = shade(o.col, 1.25);
      g.lineWidth = 2;
      rr(-o.hw + 2, -o.hh + 2, o.hw * 2 - 4, o.hh * 2 - 4, Math.max(2, rad - 2));
      g.stroke();
      if (o.n === 'Foodtruck') {
        // serving hatch with an awning on the front
        g.fillStyle = shade(o.col, 0.45);
        rr(-o.hw + 16, o.hh - 16, o.hw * 1.1, 10, 3);
        g.fill();
        for (let i = 0; i < 6; i++) {
          g.fillStyle = i % 2 ? C.sun : C.stageHi;
          g.fillRect(-o.hw + 16 + (i * o.hw * 1.1) / 6, o.hh - 6, (o.hw * 1.1) / 6 + 0.5, 8);
        }
      } else if (o.n === 'Toiletten' || o.n === 'Dixi’s') {
        // doors
        const n = o.n === 'Toiletten' ? 3 : 2,
          dw = (o.hw * 2 - 16) / n;
        for (let i = 0; i < n; i++) {
          g.fillStyle = shade(o.col, 0.55);
          rr(-o.hw + 8 + i * dw + 3, o.hh - 26, dw - 6, 22, 4);
          g.fill();
        }
      } else if (o.n === 'Merch' || o.n === 'Bar 2') {
        // striped tent roof
        g.save();
        rr(-o.hw, -o.hh, o.hw * 2, o.hh * 2, rad);
        g.clip();
        for (let i = -o.hw; i < o.hw; i += 18) {
          g.fillStyle = shade(o.col, 0.8);
          g.fillRect(i, -o.hh, 9, o.hh * 2);
        }
        g.restore();
      } else if (o.n === 'Hek') {
        // fence posts
        g.fillStyle = shade(o.col, 0.5);
        for (let i = -o.hw + 6; i <= o.hw - 6; i += 22) g.fillRect(i - 3, -o.hh - 2, 6, o.hh * 2 + 4);
      }
      if (o.hh > 12) {
        const ty = o.n === 'Foodtruck' ? -o.hh / 3 : o.n === 'Toiletten' || o.n === 'Dixi’s' ? -o.hh / 2 + 4 : 1;
        rr(-Math.min(o.hw - 8, 58), ty - 12, Math.min(o.hw - 8, 58) * 2, 24, 8);
        g.fillStyle = 'rgba(43,30,74,.55)';
        g.fill();
        text(o.n, 0, ty + 1, 17, '#fff', 800, 'center', Math.min(o.hw - 8, 58) * 2 - 8);
      }
    });
  }
  function drawObstacles() {
    // back to front: the lower an obstacle stands on the field, the later it is drawn
    const items = OBST.filter((q) => !q.mover).map((o) => ({ y: o.y + o.hh, f: () => drawBlock3D(o) }));
    items.sort((a, b) => a.y - b.y).forEach((it) => it.f());
  }
  // The visitor that is furthest along (most stands reached): the stands show their checkmark and number for this visitor
  function leadVisitor() {
    let best = null;
    for (const q of people) {
      if (q.auto || !q.order || !q.order.length) continue;
      if (q.st !== 'walk' && !(q.st === 'in' && q.order.length >= 3)) continue;
      if (!best || q.order.length > best.order.length || (q.order.length === best.order.length && q.born < best.born)) best = q;
    }
    return best;
  }
  function drawStand(c, lead) {
    // A stand is a checkpoint: a coloured tile with a thick border, a chequered flag, a pulsing ring and arrows that
    // point into it until the lead visitor has reached it; then it turns green. The fill is coloured and translucent,
    // never white or grey, so a block on top still stands out for the camera. The model of its case stands inside it.
    const M = MET[c.m],
      S = c.r + 10,
      lit = T - c.flash < 1.2,
      idx = counting() && lead ? lead.order.indexOf(c.k) : -1,
      got = idx >= 0;
    const col = got ? '#2E9E5B' : M.col,
      x0 = c.x - S,
      y0 = c.y - S;
    // until the lead visitor has it: a ring pulses outward and four arrows point into the tile ("come here")
    if (!got) {
      for (let i = 0; i < 2; i++) {
        const k = (T / 1.6 + i / 2) % 1,
          e = 6 + k * 30;
        g.strokeStyle = M.col;
        g.globalAlpha = 0.75 * (1 - k);
        g.lineWidth = 4;
        rr(x0 - e, y0 - e, (S + e) * 2, (S + e) * 2, 16 + e * 0.4);
        g.stroke();
      }
      g.globalAlpha = 1;
      const bob = 5 * Math.sin(T * 4);
      g.fillStyle = M.col;
      g.strokeStyle = C.ink;
      g.lineWidth = 2;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        if (dy === 1) continue; // no arrow on top: the nameplate is there
        const d = S + 20 + bob,
          ax = c.x - dx * d,
          ay = c.y - dy * d,
          px = -dy,
          py = dx; // perpendicular
        g.beginPath();
        g.moveTo(ax + dx * 12, ay + dy * 12);
        g.lineTo(ax - dx * 4 + px * 11, ay - dy * 4 + py * 11);
        g.lineTo(ax - dx * 4 - px * 11, ay - dy * 4 - py * 11);
        g.closePath();
        g.fill();
        g.stroke();
      }
    }
    if (lit) {
      // a visitor just arrived: a big flash ring
      const k = (T - c.flash) / 1.2;
      g.strokeStyle = col;
      g.globalAlpha = 1 - k;
      g.lineWidth = 6;
      rr(x0 - k * 36, y0 - k * 36, (S + k * 36) * 2, (S + k * 36) * 2, 14 + k * 10);
      g.stroke();
      g.globalAlpha = 1;
    }
    // floor: the colour of the stand (green once reached) over a dark base; coloured, never white
    g.fillStyle = 'rgba(24,16,48,.45)';
    rr(x0, y0, S * 2, S * 2, 14);
    g.fill();
    g.globalAlpha = 0.34;
    g.fillStyle = col;
    rr(x0, y0, S * 2, S * 2, 14);
    g.fill();
    g.globalAlpha = 1;
    // thick border with a dark edge, so the tile stands out against the grass
    g.strokeStyle = C.ink;
    g.lineWidth = 10;
    rr(x0, y0, S * 2, S * 2, 14);
    g.stroke();
    g.strokeStyle = col;
    g.lineWidth = 6;
    rr(x0, y0, S * 2, S * 2, 14);
    g.stroke();
    if (!got) {
      // marching dashes inside the border
      g.strokeStyle = shade(M.col, 1.35);
      g.lineWidth = 2;
      g.setLineDash([8, 8]);
      g.lineDashOffset = -T * 24;
      rr(x0 + 7, y0 + 7, S * 2 - 14, S * 2 - 14, 9);
      g.stroke();
      g.setLineDash([]);
      g.lineDashOffset = 0;
    }
    // checkpoint flag on the corner: a pole with a chequered pennant in the stand's colour
    const fx = x0 + 4,
      fy = y0 - 4,
      wave = (i) => Math.sin(T * 5 + i) * 1.6;
    g.fillStyle = C.ink;
    g.fillRect(fx - 2, fy - 34, 4, 38);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++) {
        g.fillStyle = (i + j) % 2 ? col : C.ink;
        g.fillRect(fx + 2 + i * 6, fy - 34 + j * 6 + wave(i), 6.5, 6.5);
      }
    // the small model of the case inside the tile, the name on top; visitors walk over it
    drawCaseAsset(c, lead);
  }

  // ---- Case assets: every stand holds a small, detailed model of its Enversed Studios case ----
  // Bar = Sendcloud (parcel hub with a conveyor), Schoonmaak = Alpheios (cleanroom pod), Stroomkast = Windpark Krammer
  // (wind turbine), EHBO = Midpoint Brabant (truck on an inspection bay). The model stands inside its tile, under the
  // nameplate; visitors walk over it. No white, grey or black surfaces: the camera would read those
  // as blocks; glass and highlights are tinted and small.
  const lin = (x0, y0, x1, y1, stops) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([o, c]) => gr.addColorStop(o, c));
    return gr;
  };
  // height of each model above its foot (at scale 1): the model is scaled to fit in the tile, under the nameplate
  const ASSET_TOP = { Bar: 96, Schoonmaak: 108, Stroomkast: 162, EHBO: 116 },
    ASSET_FIT = 66; // px of the tile height the model may use
  function assetPlace(c) {
    const S = c.r + 10,
      h = ASSET_TOP[MET[c.m].stand];
    return { x: c.x, y: c.y + S - 3, s: Math.min(0.62, ASSET_FIT / h) };
  }
  function nameplate(x, y, w, label, col, dark) {
    g.save();
    g.shadowColor = 'rgba(0,0,0,.35)';
    g.shadowBlur = 6;
    g.shadowOffsetY = 2;
    rr(x - w / 2, y - 12, w, 24, 8);
    g.fillStyle = lin(0, y - 12, 0, y + 12, [[0, shade(col, 1.12)], [1, shade(col, 0.82)]]);
    g.fill();
    g.restore();
    g.strokeStyle = shade(col, 0.5);
    g.lineWidth = 1.5;
    rr(x - w / 2, y - 12, w, 24, 8);
    g.stroke();
    text(label, x, y + 1, 14, dark ? C.ink : '#fff', 800, 'center', w - 10);
  }
  function groundShadow(x, y, rx, ry) {
    const gr = g.createRadialGradient(x, y, 2, x, y, rx);
    gr.addColorStop(0, 'rgba(10,20,10,.42)');
    gr.addColorStop(1, 'rgba(10,20,10,0)');
    g.fillStyle = gr;
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    g.beginPath();
    g.arc(0, 0, rx, 0, 7);
    g.fill();
    g.restore();
  }
  // Sendcloud: a parcel hub. Roller door, roof sign, a conveyor that carries parcels out, a stack of parcels.
  function assetSendcloud(col, lit) {
    const P = '#E0337A';
    groundShadow(6, 0, 62, 14);
    // building: side wall, front, roof
    g.fillStyle = shade(P, 0.42);
    g.beginPath();
    g.moveTo(-46, 0); g.lineTo(-46, -58); g.lineTo(-34, -70); g.lineTo(-34, -12); g.closePath();
    g.fill();
    g.fillStyle = lin(-34, -70, 22, 0, [[0, shade(P, 1.05)], [1, shade(P, 0.72)]]);
    g.fillRect(-34, -70, 56, 58);
    g.fillStyle = shade(P, 0.6);
    g.beginPath();
    g.moveTo(-46, -58); g.lineTo(-34, -70); g.lineTo(22, -70); g.lineTo(12, -58); g.closePath();
    g.fill();
    // roof edge highlight and side windows
    g.fillStyle = shade(P, 1.25);
    g.fillRect(-34, -70, 56, 2.5);
    g.fillStyle = '#3B1029';
    for (const wy of [-50, -34]) g.fillRect(-43, wy, 6, 8);
    // the Sendcloud cloud above the door
    g.fillStyle = '#FFD6E8';
    g.beginPath();
    g.arc(-14, -55, 4.5, 0, 7);
    g.arc(-8, -58, 6, 0, 7);
    g.arc(-1, -55, 4.5, 0, 7);
    g.fill();
    g.fillRect(-14, -55, 13, 4.5);
    // roller door with slats
    g.fillStyle = '#5A1E3C';
    g.fillRect(-26, -44, 32, 32);
    g.fillStyle = shade(P, 0.82);
    for (let i = 0; i < 6; i++) g.fillRect(-26, -44 + i * 5.3, 32, 3);
    // roof sign with a lightning bolt (power-up)
    g.fillStyle = '#2B1E4A';
    rr(-30, -92, 48, 18, 6);
    g.fill();
    g.fillStyle = lit ? '#FFE15A' : C.sun;
    g.beginPath();
    g.moveTo(-9, -89); g.lineTo(-15, -82); g.lineTo(-10, -82); g.lineTo(-13, -76); g.lineTo(-4, -84); g.lineTo(-9, -84); g.lineTo(-6, -89); g.closePath();
    g.fill();
    text('DASH', 6, -83, 11, '#FFC94A', 800);
    // conveyor belt with moving parcels
    g.fillStyle = '#3A2F5E';
    g.beginPath();
    g.moveTo(6, -22); g.lineTo(52, -34); g.lineTo(52, -28); g.lineTo(6, -16); g.closePath();
    g.fill();
    g.fillStyle = '#6A55A6';
    for (const lx of [14, 30, 46]) g.fillRect(lx, -24 + (lx - 6) * -0.26 + 6, 3, 18 - (lx - 6) * -0.1);
    for (let i = 0; i < 3; i++) {
      const k = (T * 0.6 + i / 3) % 1,
        px = 8 + k * 40,
        py = -22 - k * 12;
      g.fillStyle = ['#FFC94A', '#19B3A6', '#8C6BC8'][i];
      g.fillRect(px - 5, py - 9, 10, 9);
      g.fillStyle = 'rgba(43,30,74,.45)';
      g.fillRect(px - 1, py - 9, 2, 9);
    }
    // a stack of parcels next to the door
    const box = (x, y, w, h, cc) => {
      g.fillStyle = shade(cc, 0.62);
      g.fillRect(x + w, y - h + 4, 5, h - 4);
      g.fillStyle = shade(cc, 1.08);
      g.fillRect(x + 3, y - h - 3, w, 5);
      g.fillStyle = cc;
      g.fillRect(x, y - h, w, h);
      g.fillStyle = 'rgba(43,30,74,.4)';
      g.fillRect(x + w / 2 - 1.5, y - h, 3, h);
    };
    box(-50, 2, 16, 14, '#FFC94A');
    box(-48, -12, 13, 11, '#19B3A6');
    if (lit) {
      // Boost!: speed lines
      g.strokeStyle = 'rgba(255,225,90,.85)';
      g.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        const k = (T * 3 + i / 3) % 1;
        g.beginPath();
        g.moveTo(56 + k * 10, -40 - i * 8);
        g.lineTo(70 + k * 10, -40 - i * 8);
        g.stroke();
      }
    }
    return { top: -92, right: 22 };
  }
  // Alpheios: a cleanroom pod. Glass walls with reflections, a worker in a cleanroom suit, a filter unit on the roof.
  function assetAlpheios(col, lit) {
    const P = '#8C6BC8';
    groundShadow(4, 0, 58, 13);
    // plinth
    g.fillStyle = shade(P, 0.45);
    rr(-48, -10, 96, 12, 4);
    g.fill();
    // back wall and floor inside
    g.fillStyle = lin(0, -92, 0, -10, [[0, '#3B2C66'], [1, '#55408E']]);
    rr(-42, -90, 84, 80, 8);
    g.fill();
    // the worker in a suit (lavender, not white)
    const bob = Math.sin(T * 2) * 1.2;
    g.fillStyle = '#B9A6E8';
    rr(-9, -48 + bob, 18, 32, 7);
    g.fill();
    g.beginPath();
    g.arc(0, -55 + bob, 9, 0, 7);
    g.fill();
    g.fillStyle = '#2B1E4A';
    rr(-6, -58 + bob, 12, 6, 3);
    g.fill(); // visor
    g.fillStyle = '#7A5FC0';
    g.fillRect(-12, -40 + bob, 4, 16);
    g.fillRect(8, -40 + bob, 4, 16); // arms
    // airflow lines (laminar flow from the filter)
    g.strokeStyle = 'rgba(185,166,232,.35)';
    g.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const x = -32 + i * 16,
        k = (T * 0.9 + i * 0.21) % 1;
      g.beginPath();
      g.moveTo(x, -84 + k * 60);
      g.lineTo(x, -76 + k * 60);
      g.stroke();
    }
    // glass front with reflections
    g.fillStyle = 'rgba(160,140,230,.22)';
    rr(-42, -90, 84, 80, 8);
    g.fill();
    g.fillStyle = 'rgba(230,220,255,.28)';
    g.beginPath();
    g.moveTo(-36, -86); g.lineTo(-22, -86); g.lineTo(-38, -30); g.lineTo(-40, -44); g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(-14, -86); g.lineTo(-8, -86); g.lineTo(-26, -20); g.lineTo(-30, -24); g.closePath();
    g.fill();
    // frame
    g.strokeStyle = shade(P, 0.55);
    g.lineWidth = 4;
    rr(-42, -90, 84, 80, 8);
    g.stroke();
    g.beginPath();
    g.moveTo(14, -90);
    g.lineTo(14, -10);
    g.stroke(); // door edge
    // filter unit on the roof
    g.fillStyle = lin(0, -106, 0, -90, [[0, shade(P, 1.1)], [1, shade(P, 0.7)]]);
    rr(-30, -106, 60, 16, 5);
    g.fill();
    g.save();
    g.translate(0, -98);
    g.rotate(T * 6);
    g.fillStyle = '#3B2C66';
    for (let i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      g.fillRect(-1.5, -6, 3, 6);
    }
    g.restore();
    // status light: green = clean
    g.fillStyle = lit ? '#9BFFB0' : '#4CC56B';
    g.beginPath();
    g.arc(32, -80, 4, 0, 7);
    g.fill();
    if (lit)
      for (let i = 0; i < 6; i++) {
        const a = T * 4 + i,
          r = 30 + 10 * Math.sin(T * 7 + i);
        g.fillStyle = C.sun;
        g.save();
        g.translate(Math.cos(a) * r, -50 + Math.sin(a) * r * 0.7);
        g.rotate(Math.PI / 4);
        g.fillRect(-3, -3, 6, 6);
        g.restore();
      }
    return { top: -106, right: 42 };
  }
  // Windpark Krammer: a wind turbine on a dike with water, a transformer box at its foot; the rotor turns.
  function assetKrammer(col, lit) {
    const P = '#19B3A6';
    groundShadow(10, 0, 56, 12);
    // a strip of water and the dike
    g.fillStyle = lin(0, -14, 0, 2, [[0, '#2F6FB0'], [1, '#24578C']]);
    rr(-50, -12, 100, 14, 6);
    g.fill();
    g.strokeStyle = 'rgba(120,180,240,.6)';
    g.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const x = -40 + ((T * 12 + i * 34) % 90);
      g.beginPath();
      g.moveTo(x, -5);
      g.quadraticCurveTo(x + 5, -8, x + 10, -5);
      g.stroke();
    }
    g.fillStyle = '#5E9B45';
    g.beginPath();
    g.moveTo(-30, -10); g.lineTo(-16, -22); g.lineTo(26, -22); g.lineTo(40, -10); g.closePath();
    g.fill();
    // tower: tapered, lit on the left
    g.fillStyle = lin(-6, 0, 6, 0, [[0, '#7FD9CF'], [0.45, P], [1, shade(P, 0.55)]]);
    g.beginPath();
    g.moveTo(-6, -22); g.lineTo(-2.5, -112); g.lineTo(2.5, -112); g.lineTo(6, -22); g.closePath();
    g.fill();
    // nacelle
    g.fillStyle = lin(0, -120, 0, -106, [[0, '#6FD3C8'], [1, shade(P, 0.6)]]);
    rr(-6, -119, 20, 10, 4);
    g.fill();
    // rotor
    const sp = lit ? 9 : 2.2;
    g.save();
    g.translate(-6, -114);
    g.rotate(T * sp);
    for (let i = 0; i < 3; i++) {
      g.rotate((Math.PI * 2) / 3);
      g.fillStyle = lin(0, 0, 0, -46, [[0, '#4FC9BD'], [1, '#2A9C91']]);
      g.beginPath();
      g.moveTo(-2.5, 0);
      g.quadraticCurveTo(-5, -20, -1.5, -46);
      g.lineTo(1.5, -46);
      g.quadraticCurveTo(3, -20, 2.5, 0);
      g.closePath();
      g.fill();
    }
    g.fillStyle = shade(P, 0.5);
    g.beginPath();
    g.arc(0, 0, 4, 0, 7);
    g.fill();
    g.restore();
    // transformer box (the 'Stroomkast')
    g.fillStyle = shade(P, 0.45);
    g.fillRect(18, -40, 6, 22);
    g.fillStyle = lin(18, -44, 44, -18, [[0, shade(P, 1.05)], [1, shade(P, 0.7)]]);
    rr(24, -44, 22, 26, 3);
    g.fill();
    g.fillStyle = C.sun;
    g.beginPath();
    g.moveTo(36, -40); g.lineTo(30, -31); g.lineTo(35, -31); g.lineTo(32, -23); g.lineTo(40, -33); g.lineTo(35, -33); g.lineTo(38, -40); g.closePath();
    g.fill();
    if (lit) {
      // Rugwind!: gust lines
      g.strokeStyle = 'rgba(150,240,230,.8)';
      g.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        const k = (T * 2.5 + i / 3) % 1;
        g.beginPath();
        g.moveTo(-50 + k * 30, -70 + i * 12);
        g.quadraticCurveTo(-40 + k * 30, -76 + i * 12, -28 + k * 30, -70 + i * 12);
        g.stroke();
      }
    }
    return { top: -160, right: 46 };
  }
  // Midpoint Brabant: a truck on an inspection bay; a scan beam sweeps over it and a checklist board ticks off.
  function assetMidpoint(col, lit) {
    const P = '#FFC94A';
    groundShadow(4, 0, 62, 13);
    // inspection bay: frame with a roof
    g.fillStyle = '#3A2F5E';
    g.fillRect(-50, -86, 5, 86);
    g.fillRect(45, -86, 5, 86);
    g.fillStyle = lin(0, -96, 0, -84, [[0, shade(P, 1.05)], [1, shade(P, 0.7)]]);
    rr(-54, -96, 108, 12, 4);
    g.fill();
    g.fillStyle = '#2B1E4A';
    for (let i = 0; i < 9; i++) if (i % 2) g.fillRect(-54 + i * 12, -96, 12, 3);
    // lift platform
    g.fillStyle = '#5A4A8A';
    rr(-44, -8, 88, 8, 3);
    g.fill();
    // truck: trailer, cab, wheels
    g.fillStyle = lin(0, -52, 0, -14, [[0, '#3E8ED0'], [1, '#2C6AA6']]);
    rr(-40, -52, 56, 36, 4);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.12)';
    g.fillRect(-36, -48, 48, 4);
    g.fillStyle = lin(0, -44, 0, -14, [[0, '#F26B3A'], [1, '#C24E24']]);
    g.beginPath();
    g.moveTo(18, -14); g.lineTo(18, -44); g.lineTo(32, -44); g.lineTo(40, -30); g.lineTo(40, -14); g.closePath();
    g.fill();
    g.fillStyle = '#5BB8E8';
    g.beginPath();
    g.moveTo(22, -40); g.lineTo(31, -40); g.lineTo(36, -31); g.lineTo(22, -31); g.closePath();
    g.fill();
    // EHBO: a red cross on the trailer
    g.fillStyle = '#E8453C';
    g.fillRect(-16, -42, 8, 20);
    g.fillRect(-22, -36, 20, 8);
    for (const wx of [-30, -14, 30]) {
      g.fillStyle = '#2B1E4A';
      g.beginPath();
      g.arc(wx, -12, 6, 0, 7);
      g.fill();
      g.fillStyle = '#8C7FB8';
      g.beginPath();
      g.arc(wx, -12, 2.5, 0, 7);
      g.fill();
    }
    // scan beam from the roof, sweeping
    const sx = -36 + ((Math.sin(T * (lit ? 4 : 1.4)) + 1) / 2) * 72;
    g.fillStyle = lin(sx, -84, sx, -14, [[0, 'rgba(255,201,74,.55)'], [1, 'rgba(255,201,74,0)']]);
    g.beginPath();
    g.moveTo(sx - 3, -84); g.lineTo(sx + 3, -84); g.lineTo(sx + 12, -14); g.lineTo(sx - 12, -14); g.closePath();
    g.fill();
    g.fillStyle = '#FFE7A8';
    g.fillRect(sx - 4, -86, 8, 3);
    // VR headset icon on the roof and a checklist board
    g.fillStyle = '#2B1E4A';
    rr(-16, -114, 32, 16, 6);
    g.fill();
    g.fillStyle = P;
    rr(-12, -110, 10, 8, 3);
    g.fill();
    rr(2, -110, 10, 8, 3);
    g.fill();
    g.fillStyle = '#2B1E4A';
    rr(52, -60, 18, 26, 3);
    g.fill();
    for (let i = 0; i < 3; i++) {
      const on = lit || (T * 0.8 + i * 0.3) % 2 < 1.4;
      g.fillStyle = on ? '#7BD389' : '#5A4A8A';
      g.fillRect(55, -56 + i * 8, 4, 4);
      g.fillStyle = '#8C7FB8';
      g.fillRect(61, -55 + i * 8, 6, 2);
    }
    g.fillStyle = '#3A2F5E';
    g.fillRect(59, -34, 3, 34);
    return { top: -114, right: 54 };
  }
  const AC_W = 320,
    AC_H = 320,
    AC_FOOT = 290;
  const assetCv = document.createElement('canvas'),
    silCv = document.createElement('canvas');
  assetCv.width = silCv.width = AC_W;
  assetCv.height = silCv.height = AC_H;
  const assetCtx = assetCv.getContext('2d'),
    silCtx = silCv.getContext('2d');
  // 3D sprite sheets (src/game/case_sprites.js): per stand the sheet and how long one animation loop lasts (s)
  const SPRITE_W = 112; // drawn width of a 3D model in the tile
  const SPRITES = {};
  if (window.FC_CASE_SPRITES)
    for (const [stand, key, loop] of [['Bar', 'sendcloud', 3], ['Schoonmaak', 'alpheios', 2], ['Stroomkast', 'krammer', 1.2], ['EHBO', 'midpoint', 3]]) {
      const img = new Image();
      img.src = window.FC_CASE_SPRITES[key];
      SPRITES[stand] = { img, loop };
    }
  const ASSETS = { Bar: assetSendcloud, Schoonmaak: assetAlpheios, Stroomkast: assetKrammer, EHBO: assetMidpoint };
  function drawCaseAsset(c, lead) {
    const M = MET[c.m],
      pl = assetPlace(c),
      lit = T - c.flash < 1.4,
      idx = counting() && lead ? lead.order.indexOf(c.k) : -1;
    // a small hop when a visitor reaches the stand
    const hop = lit ? Math.max(0, Math.sin(((T - c.flash) / 0.35) * Math.PI)) * (T - c.flash < 0.35 ? 5 : 0) : 0;
    // draw the model in its own canvas, then put it on the field with a dark outline (a crisp, finished look)
    const main = g;
    assetCtx.setTransform(1, 0, 0, 1, 0, 0);
    assetCtx.clearRect(0, 0, AC_W, AC_H);
    const sp = SPRITES[M.stand];
    if (sp && sp.img.complete && sp.img.naturalWidth) {
      // the 3D model: one frame of its sprite sheet (row 2 = a visitor just arrived, played faster)
      const F = window.FC_CASE_SPRITES.frame,
        fi = Math.floor(((T / sp.loop) * (lit ? 3 : 1) * F.n) % F.n),
        dh = (SPRITE_W * F.h) / F.w;
      assetCtx.drawImage(sp.img, fi * F.w, (lit ? 1 : 0) * F.h, F.w, F.h, AC_W / 2 - SPRITE_W / 2, AC_FOOT - dh, SPRITE_W, dh);
    } else {
      // fallback while the sprites load: the flat model
      assetCtx.translate(AC_W / 2, AC_FOOT);
      assetCtx.scale(pl.s, pl.s);
      g = assetCtx;
      ASSETS[M.stand](M.col, lit);
      g = main;
    }
    silCtx.globalCompositeOperation = 'source-over';
    silCtx.clearRect(0, 0, AC_W, AC_H);
    silCtx.drawImage(assetCv, 0, 0);
    silCtx.globalCompositeOperation = 'source-in';
    silCtx.fillStyle = 'rgba(30,20,56,.9)';
    silCtx.fillRect(0, 0, AC_W, AC_H);
    const ox = pl.x - AC_W / 2,
      oy = pl.y - AC_FOOT - hop;
    for (const [dx, dy] of [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5], [-1, -1], [1, -1], [-1, 1], [1, 1]])
      g.drawImage(silCv, ox + dx, oy + dy);
    g.drawImage(assetCv, ox, oy);
    // the stand's name on a plate along the top of the tile
    nameplate(c.x, c.y - c.r - 10 + 14, 80, M.stand, M.col, c.m === 'veilig');
    if (idx >= 0) {
      // reached: a green badge with a checkmark and the number in which order the lead visitor reached this stand
      const bx = c.x + c.r + 14,
        by = c.y - c.r - 12,
        pulse = 1 + 0.15 * Math.max(0, 1 - (T - c.flash) / 0.5);
      g.fillStyle = '#2E9E5B';
      g.beginPath();
      g.arc(bx, by, 17 * pulse, 0, 7);
      g.fill();
      g.strokeStyle = C.ink;
      g.lineWidth = 3;
      g.stroke();
      text(`✓${idx + 1}`, bx, by + 1, 16 * pulse, '#F4FFF6', 800);
    }
  }
  function drawTerrain() {
    g.fillStyle = C.grass;
    g.fillRect(0, 0, W, H);
    g.fillStyle = C.grass2;
    for (let i = 0; i < 60; i++) {
      const x = (i * 137) % W,
        y = 120 + ((i * 251) % (H - 120));
      g.beginPath();
      g.ellipse(x, y, 22, 8, 0, 0, 7);
      g.fill();
    }
    // sand path from the gate to the stage, and the cable trench (night clues lie along it)
    const smooth = (pts) => {
      g.beginPath();
      g.moveTo(...pts[0]);
      for (let k = 1; k < pts.length - 1; k++) {
        const mx = (pts[k][0] + pts[k + 1][0]) / 2,
          my = (pts[k][1] + pts[k + 1][1]) / 2;
        g.quadraticCurveTo(pts[k][0], pts[k][1], mx, my);
      }
      g.lineTo(...pts[pts.length - 1]);
    };
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // No sand path on the field: the light path confused the camera (it looks like a block).
    for (const d of DARK) {
      // power failure: a dark patch (dark is safe for the camera: a block on top stands out)
      g.fillStyle = 'rgba(14,10,30,.62)';
      g.beginPath();
      g.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, 7);
      g.fill();
      text('Stroomstoring', d.x, d.y + 2, 15, '#B6ABD3', 800);
    }
    for (const m of MUD) {
      // Mud is drawn as a few small, separate puddles, not one big patch: a big brown oval looked like a (salmon)
      // paper block to the camera. Each puddle is too small to be a block and the gaps keep them apart. Dark, and
      // the label in dark ink (light text could look white). Walking through the area still slows visitors down.
      const k = m.rx / 100;
      for (const [dx, dy] of [[-72, -9], [-24, 10], [24, -9], [72, 10]]) {
        const px = m.x + dx * k,
          py = m.y + dy * (m.ry / 40);
        g.fillStyle = '#5E4632';
        g.beginPath();
        g.ellipse(px, py, 16 * k, 13, 0, 0, 7);
        g.fill();
        g.fillStyle = '#6E5640';
        g.beginPath();
        g.ellipse(px - 4 * k, py - 3, 6 * k, 4, 0, 0, 7);
        g.fill();
      }
      text('Modder', m.x, m.y + m.ry * 0.5 + 20, 14, C.ink, 800);
    }
    // gate
    for (const gx of LV.gates) {
      const next = phase === 'day' && gx === nextGate && !people.some((q) => !q.auto && q.st === 'walk');
      rr(gx - 62, 98, 124, 40, 12);
      g.fillStyle = next ? C.stageHi : C.ink;
      g.fill();
      text('Ingang', gx, 118, 19, C.paper, 800, 'center', 112);
      if (next) {
        const k = (T * 1.5) % 1;
        g.strokeStyle = `rgba(224,51,122,${1 - k})`;
        g.lineWidth = 4;
        rr(gx - 62 - k * 14, 98 - k * 14, 124 + k * 28, 40 + k * 28, 12 + k * 8);
        g.stroke();
      }
    }
    // stage
    rr(STAGE.x, STAGE.y, STAGE.w, STAGE.h, 14);
    g.fillStyle = C.stage;
    g.fill();
    rr(STAGE.x + 10, STAGE.y + 8, STAGE.w - 20, 30, 8);
    g.fillStyle = C.stageHi;
    g.fill();
    text('Hoofdpodium', STAGE.x + STAGE.w / 2, STAGE.y + 24, 19, '#fff', 800, 'center', STAGE.w - 36);
    drawFlag(STAGE.x + STAGE.w - 34, STAGE.y - 8);
    for (const o of OBST) {
      if (o.mover) {
        // the golf cart drives around: kept flat
        g.save();
        g.translate(o.x, o.y);
        g.rotate(o.a);
        g.fillStyle = 'rgba(0,0,0,.18)';
        rr(-o.hw + 4, -o.hh + 6, o.hw * 2, o.hh * 2, 8);
        g.fill();
        g.fillStyle = o.col;
        rr(-o.hw, -o.hh, o.hw * 2, o.hh * 2, 10);
        g.fill();
        g.fillStyle = '#2B1E4A';
        for (const wx of [-o.hw + 10, o.hw - 22])
          for (const wy of [-o.hh - 4, o.hh - 2]) g.fillRect(wx, wy, 12, 6);
        g.fillStyle = '#19B3A6';
        rr(-o.hw + 6, -o.hh + 5, o.hw - 4, o.hh * 2 - 10, 5);
        g.fill();
        text(o.n, o.hw * 0.35, 1, 13, C.ink, 800, 'center', o.hw * 1.1);
        g.restore();
        continue;
      }
      // the tall obstacles are drawn after the visitors (drawObstacles), so a visitor behind one is hidden by it
    }
    for (const w of SIDE_WALLS) {
      g.fillStyle = '#4B3B78';
      g.fillRect(w.x - w.hw, 80, w.hw * 2, H - 80);
      g.fillStyle = '#6A55A6';
      for (let y = 96; y < H; y += 44) g.fillRect(w.x - w.hw, y, w.hw * 2, 6);
    }
    drawLights(true); // string lights behind the stands
    const lead = leadVisitor();
    for (const c of CPS) drawStand(c, lead);
    for (const m of MAGS) {
      // The range around the magnet is colourless on purpose (only a faint black disc, dashed edge and black rings that
      // move outwards to show the push): a coloured glow confused the block detection. The magnet icon keeps its colour.
      const rg = g.createRadialGradient(m.x, m.y, MAGNET.core, m.x, m.y, m.r);
      rg.addColorStop(0, 'rgba(0,0,0,.12)');
      rg.addColorStop(1, 'rgba(0,0,0,.03)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(m.x, m.y, m.r, 0, 7);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,.2)';
      g.lineWidth = 2;
      g.setLineDash([6, 8]);
      g.beginPath();
      g.arc(m.x, m.y, m.r, 0, 7);
      g.stroke();
      g.setLineDash([]);
      for (let i = 0; i < 3; i++) {
        const ph = (T / 1.6 + i / 3) % 1,
          r = MAGNET.core + (m.r - MAGNET.core) * ph; // rings move outward: the magnet pushes visitors away
        g.strokeStyle = `rgba(0,0,0,${0.16 * Math.sin(ph * Math.PI)})`;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(m.x, m.y, r, 0, 7);
        g.stroke();
      }
      g.fillStyle = '#3A2F5E';
      g.beginPath();
      g.arc(m.x, m.y, MAGNET.core + 4, 0, 7);
      g.fill();
      g.save();
      g.translate(m.x, m.y);
      g.lineCap = 'butt';
      g.lineWidth = 11;
      g.strokeStyle = '#19B3A6';
      g.beginPath();
      g.arc(0, -3, 11, Math.PI, 0);
      g.lineTo(11, 10);
      g.moveTo(-11, -3);
      g.lineTo(-11, 10);
      g.stroke();
      g.fillStyle = '#5A6B8C';
      g.fillRect(-16.5, 6, 11, 7);
      g.fillRect(5.5, 6, 11, 7);
      g.restore();
    }
    if (phase === 'night')
      for (const s of SPOTS) {
        g.fillStyle = s.clue ? '#3A2F22' : '#4A4A4A';
        g.beginPath();
        g.arc(s.x, s.y, 7, 0, 7);
        g.fill();
      }
  }
  // finish flag on a pole at the main stage: the goal of every visitor (checks in ink and pale yellow, not white)
  function drawFlag(x, y) {
    g.fillStyle = C.ink;
    g.fillRect(x - 2, y - 62, 4, 64);
    const w = 42,
      h = 28,
      n = 6,
      m = 4,
      wave = (i) => Math.sin(T * 4 + i * 0.9) * 2.5;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        g.fillStyle = (i + j) % 2 ? C.ink : C.light;
        g.fillRect(x + 2 + (i * w) / n, y - 62 + (j * h) / m + wave(i), w / n + 0.5, h / m + 0.5);
      }
  }
  // Idle screen: small '?' boxes on the elements; tapping one unfolds what that element is in the game
  function tipList() {
    const t = [
      { x: GATE.x + 84, y: 118, t: 'Ingang', s: 'Hier komen de bezoekers binnen, één voor één.' },
      { x: STAGE.x + STAGE.w - 8, y: STAGE.y - 74, t: 'Finish: het hoofdpodium', s: 'Breng genoeg bezoekers hierheen om de dag te halen.' },
      ...CPS.map((c) => ({ x: c.x - c.r - 22, y: c.y + c.r - 4, t: `Checkpoint: ${MET[c.m].stand}`, s: `Een stand van ${CASES[MET[c.m].cs].n}. Breng een bezoeker langs alle 3 de stands naar de finish; een gehaalde stand wordt groen met een vinkje en een nummer.` })),
      ...MAGS.map((m) => ({ x: m.x - 30, y: m.y - 30, t: 'Magneet', s: 'Duwt bezoekers opzij en stuurt ze een andere kant op. Bouw er een route omheen.' })),
      { x: OBST[0].x + OBST[0].hw - 4, y: OBST[0].y - OBST[0].hh - 4, t: 'Obstakel', s: 'Bezoekers botsen ertegen en lopen eromheen.' },
      { x: W / 2 + 110, y: 37, t: 'Doel', s: 'Een dag is klaar als één bezoeker langs alle 3 stands naar de finish is gelopen. Hoe minder bezoekers je nodig hebt, hoe beter.' },
      { x: W - 70, y: H - 120, t: TOUCH_FENCES ? 'Hekken' : 'Blokken', s: (TOUCH_FENCES ? 'Tik op het veld voor een hek.' : 'Leg een blok op het scherm: dat wordt een hek.') + ' Bezoekers ketsen erop af.' },
    ];
    return t;
  }
  function tipAt(x, y) {
    const L0 = tipList();
    for (let i = 0; i < L0.length; i++) if (Math.hypot(x - L0[i].x, y - L0[i].y) < 30 * UI) return i;
    return -1;
  }
  function drawTips() {
    const L0 = tipList();
    L0.forEach((q, i) => {
      const r = 15 * UI * (1 + 0.08 * Math.sin(T * 3 + i)),
        on = tip && tip.i === i;
      rr(q.x - r, q.y - r, r * 2, r * 2, 7);
      g.fillStyle = on ? C.sun : 'rgba(43,30,74,.92)';
      g.fill();
      text('?', q.x, q.y + 1, 19, on ? C.ink : C.sun, 800);
    });
    if (!tip) return;
    const q = L0[tip.i];
    if (!q) return;
    const bw = Math.min(W - 60, 380 * UI),
      ls = lines(q.s, bw - 32, 17, 500),
      lh = 17 * UI * 1.3,
      bh = 24 * UI + 26 * UI + ls.length * lh + 14 * UI,
      bx = Math.max(20, Math.min(W - bw - 20, q.x - bw / 2)),
      by = q.y + 26 + bh < H - 20 ? q.y + 26 : q.y - 26 - bh;
    const k = Math.min(1, (T - tip.at) / 0.18);
    g.globalAlpha = k;
    rr(bx, by, bw, bh, 16);
    g.fillStyle = 'rgba(43,30,74,.96)';
    g.fill();
    g.strokeStyle = C.sun;
    g.lineWidth = 2;
    g.stroke();
    text(q.t, bx + bw / 2, by + 14 * UI + 12 * UI, 21, C.sun, 800, 'center', bw - 30);
    ls.forEach((l, j) => text(l, bx + bw / 2, by + 14 * UI + 26 * UI + lh * (j + 0.5), 17, C.paper, 500));
    g.globalAlpha = 1;
  }
  function drawLights(on) {
    // festoon string lights along the top
    for (let i = 0; i < 14; i++) {
      const x = 30 + i * 56,
        y = 150 + Math.sin(i * 1.1) * 8,
        k = on ? 0.6 + 0.4 * Math.sin(T * 2 + i) : 0.15;
      g.fillStyle = `rgba(255,${180 + ((i * 37) % 60)},${80 + ((i * 53) % 120)},${k})`;
      g.beginPath();
      g.arc(x, y, 7, 0, 7);
      g.fill();
    }
    g.strokeStyle = 'rgba(43,30,74,.5)';
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i < 14; i++) {
      const x = 30 + i * 56,
        y = 150 + Math.sin(i * 1.1) * 8;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  }
  function drawPerson(p) {
    let x = p.x,
      y = p.y;
    if (p.st === 'in') {
      x = p.stand[0];
      y = p.stand[1] + Math.sin(T * 6 + p.ph) * 3;
    }
    const bob =
      p.st === 'walk' ? Math.sin(p.ph) * 2 - (p.hop > 0 ? Math.sin((p.hop / 0.3) * Math.PI) * 12 : 0) : 0;
    const big = p.st === 'walk' && !p.auto;
    if (big) {
      g.save();
      g.translate(x, y);
      g.scale(1.35, 1.35);
      g.translate(-x, -y);
    }
    g.fillStyle = 'rgba(0,0,0,.2)';
    g.beginPath();
    g.ellipse(x, y + 9, 8, 3.5, 0, 0, 7);
    g.fill();
    const st = p.auto ? 2 : fillOf(p);
    if (st === 2 && !p.auto) {
      g.fillStyle = 'rgba(255,201,74,.45)';
      g.beginPath();
      g.arc(x, y - 3 + bob, 15, 0, 7);
      g.fill();
    } // past all three stands: golden glow
    g.fillStyle = p.col;
    rr(x - 7, y - 6 + bob, 14, 14, 5);
    g.fill();
    g.strokeStyle = 'rgba(43,30,74,.6)';
    g.lineWidth = 1.5;
    rr(x - 7, y - 6 + bob, 14, 14, 5);
    g.stroke();
    g.fillStyle = '#F3C9A4';
    g.beginPath();
    g.arc(x, y - 11 + bob, 5.5, 0, 7);
    g.fill();
    if (p.checkT > 0) text('✓', x + 14, y - 16, 18, '#7BD389', 800);
    if (p.sparkT > 0)
      for (let i = 0; i < 4; i++) {
        const a = T * 6 + i * 1.6;
        g.fillStyle = C.sun;
        g.fillRect(x + Math.cos(a) * 14 - 2, y - 4 + Math.sin(a) * 14 - 2, 4, 4);
      }
    if (big) {
      g.restore();
      // name label with one coloured dot per stand this visitor already visited, in the order reached
      const lbl = p.name,
        dots = (p.order || []).map((k) => CPS[k]).filter(Boolean);
      g.font = `700 ${14 * UI}px ${FONT}`;
      const dw = dots.length ? dots.length * 12 * UI + 4 * UI : 0,
        tw = g.measureText(lbl).width + 12 * UI + dw,
        th = 20 * UI;
      rr(x - tw / 2, y - 28 - th, tw, th, th / 2);
      g.fillStyle = 'rgba(43,30,74,.82)';
      g.fill();
      text(lbl, x - dw / 2, y - 28 - th / 2, 14, C.paper, 700);
      dots.forEach((c, i) => {
        g.fillStyle = MET[c.m].col;
        g.beginPath();
        g.arc(x + tw / 2 - dw + 4 * UI + i * 12 * UI + 4 * UI, y - 28 - th / 2, 4.5 * UI, 0, 7);
        g.fill();
      });
    }
    if (p.st === 'in' && Math.sin(T * 3 + p.ph) > 0.6) {
      g.strokeStyle = '#F3C9A4';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x - 6, y - 6);
      g.lineTo(x - 10, y - 18);
      g.moveTo(x + 6, y - 6);
      g.lineTo(x + 10, y - 18);
      g.stroke();
    }
  }
  // version C: the case name in a small dark label under each stand
  function drawCaseTags() {
    for (const c of CPS) {
      const name = CASES[MET[c.m].cs].n,
        ty = c.y + c.r + 10 + 16;
      g.font = `800 ${13 * UI}px ${FONT}`;
      const tw = g.measureText(name).width + 16 * UI;
      rr(c.x - tw / 2, ty - 11 * UI, tw, 22 * UI, 11 * UI);
      g.fillStyle = 'rgba(43,30,74,.9)';
      g.fill();
      text(name, c.x, ty + 1, 13, C.sun, 800);
    }
  }
  function drawFences() {
    for (const f of fences) {
      const k = Math.min(1, (T - f.born) / 0.2);
      g.save();
      g.translate(f.x, f.y);
      g.rotate(f.a);
      g.globalAlpha = f.out ? 0.4 : k;
      g.fillStyle = 'rgba(0,0,0,.2)';
      rr(-f.hw + 3, -f.hh + 5, f.hw * 2, f.hh * 2, 6);
      g.fill();
      g.fillStyle = f.out ? C.red : C.fence;
      rr(-f.hw, -f.hh, f.hw * 2, f.hh * 2, 6);
      g.fill();
      g.restore();
      if (f === sel && !f.out) {
        const [hx, hy] = handle(f);
        g.strokeStyle = C.ink;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(f.x + Math.cos(f.a) * f.hw, f.y + Math.sin(f.a) * f.hw);
        g.lineTo(hx, hy);
        g.stroke();
        g.fillStyle = C.ink;
        g.beginPath();
        g.arc(hx, hy, 15 * UI, 0, 7);
        g.fill();
        text('⟳', hx, hy + 1, 20, C.paper, 800);
        const [qx, qy] = delHandle(f);
        g.strokeStyle = C.red;
        g.beginPath();
        g.moveTo(f.x - Math.cos(f.a) * f.hw, f.y - Math.sin(f.a) * f.hw);
        g.lineTo(qx, qy);
        g.stroke();
        g.fillStyle = C.red;
        g.beginPath();
        g.arc(qx, qy, 15 * UI, 0, 7);
        g.fill();
        text('✕', qx, qy + 1, 18, '#fff', 800);
      }
    }
  }
  function drawHud() {
    rr(16, 14, W - 32, 44, 14);
    g.fillStyle = 'rgba(43,30,74,.86)';
    g.fill();
    if (phase === 'attract') {
      text(`☀ ${LV.name}`, 36, 37, 20, C.paper, 800, 'left');
      text('Wie helpt de crew?', W - 36, 37, 18, C.sun, 800, 'right', 300);
    }
    if (phase === 'day' && !armed) {
      text(`☀ ${LV.name}`, 36, 37, 20, C.paper, 800, 'left');
      const left = Math.max(0, Math.ceil(WAIT_S - (T - dayStart)));
      text(TOUCH_FENCES ? `Tik om verder te spelen · ${left} s` : `Verleg een blok om verder te spelen · ${left} s`, W - 36, 37, 18, C.sun, 800, 'right', 520);
    } else if (phase === 'day' || phase === 'dusk') {
      text(
        phase === 'day'
          ? UI > 1.2
            ? `☀ ${LV.name} ${Math.max(1, stats.sent)}`
            : `☀ ${LV.name}  bezoeker ${Math.max(1, stats.sent)}`
          : `☀ ${LV.name} voorbij`,
        36,
        37,
        20,
        C.paper,
        800,
        'left',
      );
      // goal: one visitor past all 3 stands to the finish; the dots show, in order, the stands the lead visitor reached
      const lead = leadVisitor(),
        got = lead ? lead.order : [],
        done = stats.fill[2] >= 1;
      text('Doel', W / 2 - 82, 37, 18, C.paper, 700, 'right');
      for (let i = 0; i < 3; i++) {
        const c = CPS[got[i]];
        g.fillStyle = c ? MET[c.m].col : 'rgba(255,255,255,.2)';
        g.beginPath();
        g.arc(W / 2 - 64 + i * 20, 37, 7, 0, 7);
        g.fill();
      }
      text('→ 🏁', W / 2 + 4, 37, 18, done ? '#7BD389' : C.sun, 800, 'left');
      text(
        !TOUCH_FENCES ? `Blokken ${window.CAM ? CAM.wallList().length : 0}` : `Hekken ${fences.length}`,
        W - 36,
        37,
        20,
        C.paper,
        700,
        'right',
      );
    }
    if (phase === 'night') {
      text(`☾ ${LV.name}nacht`, 36, 37, 20, C.paper, 800, 'left');
      text(`Sporen ${stats.clues}/3`, W / 2 + 20, 37, 20, C.sun, 800);
      const b = battery / nightLen;
      rr(W - 196, 26, 150, 22, 6);
      g.strokeStyle = C.paper;
      g.lineWidth = 2;
      g.stroke();
      rr(W - 193, 29, 144 * b, 16, 4);
      g.fillStyle = b > 0.25 ? '#7BD389' : C.red;
      g.fill();
      g.fillStyle = C.paper;
      g.fillRect(W - 44, 32, 4, 10);
    }
    if (phase === 'day' && phaseT < 10) {
      rr(60, H - 74, W - 120, 50, 14);
      g.fillStyle = 'rgba(43,30,74,.86)';
      g.fill();
      text(
        !TOUCH_FENCES
          ? 'Leid bezoekers met je blokken langs de stands naar de finish'
          : TOUCH
            ? 'Tik: hek · sleep: verplaatsen · ⟳: draaien · ✕: weg'
            : 'Klik: hek · sleep: verplaatsen · ⟳/scroll: draaien · ✕: weg',
        W / 2,
        H - 49,
        17,
        C.paper,
        600,
      );
    }
  }
  function drawDark() {
    const d = dark.getContext('2d');
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, W, H);
    let a = 1;
    if (phase === 'dusk')
      a =
        Math.max(0, Math.min(1, (phaseT - 2.2) / 1.5)) *
        (phaseT < 3.4 ? (Math.sin(phaseT * 12) > 0 ? 1 : 0.55) : 1);
    d.fillStyle = C.night;
    d.globalAlpha = a;
    d.fillRect(0, 0, W, H);
    d.globalAlpha = 1;
    if (phase === 'night' && ptr.in && battery > 0) {
      const R = 120 * (0.75 + 0.25 * Math.min(1, battery / 8));
      d.globalCompositeOperation = 'destination-out';
      const gr = d.createRadialGradient(ptr.x, ptr.y, R * 0.25, ptr.x, ptr.y, R);
      gr.addColorStop(0, 'rgba(0,0,0,1)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = gr;
      d.beginPath();
      d.arc(ptr.x, ptr.y, R, 0, 7);
      d.fill();
    }
    g.drawImage(dark, 0, 0);
    if (phase === 'night' && ptr.in && battery > 0) {
      const gr = g.createRadialGradient(ptr.x, ptr.y, 0, ptr.x, ptr.y, 120);
      gr.addColorStop(0, 'rgba(255,231,168,.22)');
      gr.addColorStop(1, 'rgba(255,231,168,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(ptr.x, ptr.y, 120, 0, 7);
      g.fill();
    }
  }
  const dark = document.createElement('canvas');
  dark.width = W;
  dark.height = H;
  function drawSpotsLit() {
    // marks on spots that are lit or already found
    for (const s of SPOTS) {
      const lit = ptr.in && Math.hypot(ptr.x - s.x, ptr.y - s.y) < 120;
      if (found[s.id]) {
        g.fillStyle = s.clue ? C.teal : '#9AA3AF';
        g.beginPath();
        g.arc(s.x, s.y, 14, 0, 7);
        g.fill();
        text(s.clue ? '✓' : '–', s.x, s.y + 1, 16, '#fff', 800);
        continue;
      }
      if (!lit) continue;
      g.strokeStyle = 'rgba(255,231,168,.9)';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(s.x, s.y, 22 + Math.sin(T * 5) * 2, 0, 7);
      g.stroke();
      if (hold.key === 's' + s.id && hold.t > 0) {
        g.strokeStyle = C.sun;
        g.lineWidth = 6;
        g.beginPath();
        g.arc(s.x, s.y, 30, -Math.PI / 2, -Math.PI / 2 + hold.t * Math.PI * 2);
        g.stroke();
      }
    }
  }
  function drawChoices() {
    if (!choiceShown || phase !== 'night') return;
    for (let i = 0; i < 3; i++) {
      const y = CH_Y[i],
        on = hold.key === 'c' + i;
      rr(96, y - 42, W - 192, 84, 16);
      g.fillStyle = on ? C.sun : '#3A2F5E'; // dark, not cream: the camera must not see the answers as white blocks
      g.fill();
      wrap(CHOICES[i].t, W / 2, y - (CHOICES[i].t.length > 34 ? 12 : 0), W - 260, 24, on ? C.ink : C.paper, 700);
      if (on && hold.t > 0) {
        g.strokeStyle = C.stageHi;
        g.lineWidth = 6;
        rr(96, y - 42, (W - 192) * Math.min(1, hold.t), 84, 16);
        g.save();
        g.clip();
        g.fillStyle = 'rgba(224,51,122,.18)';
        g.fillRect(96, y - 42, (W - 192) * hold.t, 84);
        g.restore();
      }
    }
  }
  function drawBanner() {
    if (!banner || T > banner.until) return;
    const k = Math.min(1, (banner.until - T) / 0.3, (T - (banner.until - 2.6)) / 0.25 + 1);
    g.globalAlpha = Math.max(0, Math.min(1, k));
    const y = 240;
    const pad = 16 * UI,
      th = 30 * UI * 1.2,
      sl = banner.s ? lines(banner.s, W - 200, 19, 500) : [],
      lh = 19 * UI * 1.3,
      h = pad * 2 + th + (sl.length ? 4 * UI + sl.length * lh : 0),
      top = y - h / 2;
    rr(70, top, W - 140, h, 20);
    g.fillStyle = 'rgba(43,30,74,.93)';
    g.fill();
    text(banner.t, W / 2, top + pad + th / 2, 30, C.sun, 800, 'center', W - 180);
    sl.forEach((l, i) => text(l, W / 2, top + pad + th + 4 * UI + lh * (i + 0.5), 19, C.paper, 500));
    g.globalAlpha = 1;
  }
  function drawAttract() {
    // idle: no title screen, the game itself. Only a hint at the bottom and the '?' tips.
    const k = 0.75 + 0.25 * Math.sin(T * 2.4);
    rr(60, H - 96, W - 120, 72, 14);
    g.fillStyle = 'rgba(43,30,74,.88)';
    g.fill();
    // the story in one line: you are the crew leader of the festival
    text('Jij bent de crewleider van het festival!', W / 2, H - 75, 17, C.paper, 700, 'center', W - 150);
    g.globalAlpha = k;
    text(
      TOUCH_FENCES ? 'Tik op het veld en help de bezoekers naar de finish 🏁' : 'Leg een blok en help de bezoekers naar de finish 🏁',
      W / 2,
      H - 47,
      18,
      C.sun,
      800,
      'center',
      W - 150,
    );
    g.globalAlpha = 1;
    drawTips();
  }
  // End of the weekend (after Sunday): the festival is built. A short summary, then idle again.
  // Festival levels by how many visitors you needed in the whole weekend (fewer = better): the 'range' of what you built
  const TIERS = [
    [0, 'Topfestival'],
    [3 * GOOD_MAX + 1, 'Groot festival'], // Topfestival: every day 'goed' (at most GOOD_MAX visitors a day, 24)
    [37, 'Stadsfestival'],
    [46, 'Dorpsfeest'], // from here: on average more than OK_MAX (15) a day
    [61, 'Buurtfeestje'],
  ];
  const TIER_MAX = 70;
  const tierOf = (n) => TIERS.reduce((a, t, i) => (n >= t[0] ? i : a), 0);
  function drawEnd() {
    // after Zondag: a short closing card (no meters, no recap, no QR code), then the gates open again
    g.fillStyle = 'rgba(18,14,31,.55)';
    g.fillRect(0, 0, W, H);
    const x = 60,
      w = W - 120,
      bh = 340,
      y = Math.max(100, (H - bh) / 2);
    rr(x, y, w, bh, 26);
    g.fillStyle = '#2B1E4A'; // dark: the camera must not see the card as a big white block
    g.fill();
    const ti = tierOf(weekendSent);
    text('Het festival staat!', W / 2, y + 48, 40, C.sun, 800, 'center', w - 60);
    text(`${weekendSent} bezoekers nodig · ${TIERS[ti][1]}`, W / 2, y + 94, 26, C.paper, 800, 'center', w - 120);
    // the range: five festival levels on one bar, with your spot marked
    const bx = x + 40,
      bw = w - 80,
      by = y + 150,
      seg = (c) => bx + bw * Math.min(1, c / TIER_MAX);
    TIERS.forEach(([from, name], i) => {
      const x0 = seg(from),
        x1 = i + 1 < TIERS.length ? seg(TIERS[i + 1][0]) : bx + bw,
        reached = i <= ti;
      g.fillStyle = reached ? (i === ti ? C.sun : '#8A7A3A') : 'rgba(255,255,255,.12)';
      g.fillRect(x0 + 1, by - 8, x1 - x0 - 2, 16);
      text(name, (x0 + x1) / 2, by + 26, 13, i === ti ? C.sun : reached ? C.paper : '#8F84AD', i === ti ? 800 : 600, 'center', x1 - x0 - 4);
      text(String(from), x0 + 2, by - 20, 12, '#8F84AD', 600, 'left');
    });
    const mx = seg(weekendSent);
    g.fillStyle = C.stageHi;
    g.beginPath();
    g.moveTo(mx, by - 12);
    g.lineTo(mx - 9, by - 26);
    g.lineTo(mx + 9, by - 26);
    g.closePath();
    g.fill();
    // per day: visitors needed and the verdict
    const my = y + 226;
    dayLog.forEach((d, i) => {
      const cx = x + 40 + i * ((w - 80) / 3),
        cw = (w - 80) / 3 - 12;
      text(d.day, cx + cw / 2, my - 6, 16, C.paper, 700, 'center', cw);
      text(`${d.sent} bezoeker${d.sent > 1 ? 's' : ''} · ${d.vd.t}`, cx + cw / 2, my + 18, 14, d.vd.col === C.red ? '#FF8A7A' : d.vd.k === 'goed' ? '#7BD389' : C.sun, 700, 'center', cw);
    });
    const left = Math.max(0, Math.ceil(END_S() - phaseT));
    text(`Over ${left} s gaan de poorten weer open`, W / 2, y + bh - 30, 17, '#B6ABD3', 600, 'center', w - 60);
  }

  function frame() {
    g.clearRect(0, 0, W, H);
    drawTerrain();
    for (const p of people) drawPerson(p);
    drawObstacles();
    for (const f of puffs) {
      // a visitor who got stuck leaves the field: a short, quiet puff, no text
      const a = (T - f.at) / 0.7;
      if (a > 1) continue;
      g.globalAlpha = 1 - a;
      g.fillStyle = '#B6ABD3';
      for (let i = 0; i < 5; i++) {
        const an = i * 1.26;
        g.beginPath();
        g.arc(f.x + Math.cos(an) * 14 * a, f.y - 6 + Math.sin(an) * 10 * a - a * 10, 5 * (1 - a * 0.5), 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    puffs = puffs.filter((f) => T - f.at < 0.7);
    drawFences();
    drawCaseTags();
    let calibrating = false;
    if (window.CAM) {
      calibrating = CAM.state().calibrating;
      if (!calibrating) {
        g.save();
        CAM.draw(g, performance.now()); // block outlines straight onto the field
        g.restore();
      } else {
        const cl = camLayer.getContext('2d');
        cl.clearRect(0, 0, W, H);
        CAM.draw(cl, performance.now());
      }
    }
    if (phase === 'dusk' || phase === 'night') {
      g.fillStyle = `rgba(255,120,40,${phase === 'dusk' ? Math.min(0.25, phaseT / 8) : 0})`;
      g.fillRect(0, 0, W, H);
      drawDark();
      drawSpotsLit();
      drawChoices();
    }
    if (phase !== 'end') drawHud();
    if (phase === 'attract') drawAttract();
    if (phase === 'end') drawEnd();
    for (const q of phase === 'end' ? [] : pops) {
      const a = T - q.at;
      if (a > 1.8) continue;
      g.globalAlpha = Math.min(1, (1.8 - a) / 0.4);
      // popup sized to its (scaled) text; long text wraps, so it never runs out of its box or off the field
      const ls = lines(q.t, W - 80, 18, 800),
        lh = 18 * UI * 1.25,
        tw = Math.min(W - 40, Math.max(...ls.map((l) => g.measureText(l).width)) + 28 * UI),
        th = ls.length * lh + 14 * UI;
      const qx = Math.max(tw / 2 + 10, Math.min(W - tw / 2 - 10, q.x)),
        cy = Math.max(th / 2 + 100, Math.min(H - th / 2 - 10, q.y - a * 18));
      rr(qx - tw / 2, cy - th / 2, tw, th, Math.min(16 * UI, th / 2));
      g.fillStyle = 'rgba(43,30,74,.9)';
      g.fill();
      ls.forEach((l, i) =>
        text(l, qx, cy - th / 2 + 7 * UI + lh * (i + 0.5), 18, q.col, 800, 'center', tw - 16),
      );
      g.globalAlpha = 1;
    }
    pops = pops.filter((q) => T - q.at <= 1.8);
    drawBanner();
    if (calibrating) g.drawImage(camLayer, 0, 0); // calibration screens on top of everything
  }
  // One frame, called by Phaser from FestivalScene.update(): game rules, then drawing into `view`.
  // Fixed small steps: visitors move and bounce the same on a slow computer (a slow frame is caught up in steps of
  // at most 1/60 s instead of one big jump, which made visitors stutter and sometimes slip through a block).
  const STEP = 1 / 60;
  function tick(dt) {
    let rest = Math.min(0.1, Math.max(0, dt));
    while (rest > 1e-6) {
      const s = Math.min(STEP, rest);
      update(s);
      rest -= s;
    }
    frame();
  }
  window.FC_ENGINE = { view, W, H, tick };
  addEventListener('fc-touch', () => {
    lastInput = T;
    if (phase === 'attract' && window.CAM && CAM.wallList().length) go('day');
  }); // laying a block starts the game
  addEventListener('fc-toast', (e) => {
    const d = document.createElement('div');
    d.innerHTML = e.detail;
    const parts = [...d.querySelectorAll('small')].map((x) => {
      const t = x.textContent;
      x.remove();
      return t;
    });
    say(d.textContent.trim(), parts.join(' '), 3.2);
  });
  go('attract'); // the loop itself is started by Phaser (src/main.js)
  window.__fc = {
    crew: () => ({
      cause,
      obst: OBST.map((o) => o.n),
      mud: MUD.length,
      fences: MAX_FENCES,
      choices: CHOICES.map((c) => c.t),
      spots: SPOTS.map((s) => s.t),
    }),
    step: (dt) => update(dt),
    // test: play day li with these fences until that day is over; returns its stats (cpf: which stands were reached)
    sim: (li, fs, secs = 240) => {
      go('attract');
      go('day', li);
      for (const [x, y, a] of fs) fences.push({ x, y, a, hw: 70, hh: 12, born: 0 });
      dayStats = null;
      for (let k = 0; k < secs * 60 && !dayStats; k++) {
        lastInput = T;
        update(1 / 60);
      }
      const r = dayStats || { ...stats, cpf: CPS.map((c) => c.flash > 0) };
      go('attract');
      return r;
    },
    cfg: (li, o) => Object.assign(LEVELS[li], o),
    play: (li) => {
      go('attract');
      go('day', li);
    },
    pp: () => people.map((p) => [Math.round(p.x), Math.round(p.y), p.st]),
    poke: () => {
      lastInput = T;
    },
    state: () => ({
      day: L,
      phase,
      phaseT,
      stats,
      people: people.length,
      fences: fences.length,
      found: Object.keys(found),
    }),
    go,
    fences: () => fences,
  };
})();
