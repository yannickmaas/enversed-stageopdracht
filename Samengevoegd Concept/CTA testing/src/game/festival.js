/*
 * Festivalcrew – samengevoegd concept
 * De spelregels: jij bent de crewleider en bouwt in drie dagen het festival op. Bezoekers komen binnen bij de ingang;
 * met blokken (hekken) leid je ze langs de stands (Schoonmaak, Bar, EHBO, Stroomkast) naar de finish bij het hoofdpodium.
 * Elke stand die een bezoeker haalt, vult de meter van die stand. Een dag loopt direct door in de volgende.
 * Gebruikt window.CAM uit src/camera/camera.js als die er is; zonder camera werkt alles met touch of muis.
 * Phaser (src/scenes/FestivalScene.js) draait de gameloop en toont het speelveld: deze file tekent elk
 * frame in het canvas `view`, dat de scene als Phaser-texture laat zien. De invoer (touch/muis) loopt via `cv`,
 * het canvas van Phaser zelf.
 */
(() => {
  const cv = document.getElementById('c'),
    view = document.createElement('canvas'),
    g = view.getContext('2d'),
    W = 792,
    H = 1152;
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
        { n: 'Hek', x: 250, y: 660, hw: 115, hh: 9, a: 0.22, col: '#9A5B34' }, // Vrijdag iets eenvoudiger: korter hek (was 140)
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
        [440, 580], // was [120, 520]: na checkpoint 1 onbereikbaar zonder overlappende blokken
        [480, 870],
      ],
      mags: [[660, 590, 120]], // Vrijdag iets eenvoudiger: kleiner magneetbereik (was 150)
    },
    // Zaterdag en zondag: hetzelfde veld als vrijdag (zie het blok direct hieronder), alleen de stands staan anders,
    // plus één nieuw obstakel per dag (extra).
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
      ], // getest: route 1-2-3-podium haalbaar met 3 losse blokken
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
      ], // getest: route 1-2-3-podium haalbaar met 2 losse blokken
    },
  ];
  {
    const F = LEVELS[0];
    for (const d of LEVELS.slice(1))
      for (const k of ['gate', 'gates', 'stage', 'obst', 'mud', 'path', 'gen', 'fuse', 'cable', 'spots', 'mags'])
        if (!(k in d)) d[k] = F[k];
  }
  // Stands (the checkpoints): every stand a visitor passes adds to the meter of that stand and gives points.
  // fill (for the stats): 0 stands = leeg, 1-2 = halfvol, all 3 = vol.
  const R_CP = 42,
    STAND_GAIN = 4; // meter % per visitor at a stand (a good weekend ends around 70-80%)
  // The four meters, each with the colour and name of its stand (kind, meter, colour, stand). Not white, grey or salmon: the camera would see those as blocks.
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
  // ---- CTA variants: field test in the Experience Center (which version makes Enversed Studios most memorable?) ----
  // index.html?cta=A … E picks a version; ?cta=wissel rotates A→E for every new player (start from the attract screen).
  // Every finished day is logged in this browser; press L to download the log as CSV.
  const CTA_URL = 'https://enversedstudios.com/en/showcases/'; // link behind the QR code (version E): the cases
  // The versions are steps in how visible Enversed Studios is, all inside the game (based on the cases):
  const CTA_VARIANTS = {
    A: 'Controle: stands zonder case',
    B: 'Casenaam bij elke stand',
    C: 'Casenaam + korte uitroep bij een stand',
    D: 'C + terugblik op de cases na zondag',
    E: 'D + QR-code naar de cases',
  };
  const showCaseName = () => CTA !== 'A',
    showCaseLine = () => 'CDE'.includes(CTA),
    showCaseRecap = () => 'DE'.includes(CTA);
  const CTA_PARAM = (new URLSearchParams(location.search).get('cta') || 'A').toUpperCase();
  const CTA_ROTATE = CTA_PARAM === 'WISSEL';
  let CTA = CTA_VARIANTS[CTA_PARAM] ? CTA_PARAM : 'A';
  function nextVariant() {
    if (!CTA_ROTATE) return;
    let i = 0;
    try {
      i = +(localStorage.getItem('fc_cta_i') || 0);
      localStorage.setItem('fc_cta_i', String(i + 1));
    } catch (e) {}
    CTA = 'ABCDE'[i % 5];
    showVariant();
  }
  function showVariant() {
    const el = document.getElementById('ctaInfo');
    if (el) el.textContent = CTA; // only the version letter (A–E), as in the log
  }
  if (CTA_ROTATE) nextVariant();
  else showVariant();
  const ctaLink = (extra = '') =>
    `${CTA_URL}${CTA_URL.includes('?') ? '&' : '?'}utm_source=experience-center&utm_medium=festivalcrew&utm_campaign=cta-${CTA.toLowerCase()}${extra}`;
  // crew profile (version E): the meter the player kept highest
  const PROFILES = {
    sfeer: ['De Sfeermaker', 'Jij zorgt dat iedereen het naar zijn zin heeft.'],
    veilig: ['De Veiligheidsbewaker', 'Bij jou gaat niemand onnodig risico lopen.'],
    onderhoud: ['De Onderhoudsheld', 'Jij houdt het terrein netjes en alles draaiende.'],
    stroom: ['De Stroomexpert', 'Bij jou valt de stroom nooit uit.'],
  };
  const profileOf = (m) => Object.keys(PROFILES).reduce((a, k) => (m[k] > m[a] ? k : a), 'sfeer');
  // log of finished days for the field test
  function logDay() {
    try {
      const log = JSON.parse(localStorage.getItem('fc_cta_log') || '[]');
      log.push({ tijd: new Date().toISOString(), versie: CTA, dag: LV.name, bezoekers: stats.sent, meters: meterAvg(),
        niveau: TIERS[tierOf(weekendSent + stats.sent)][1], podium: stats.arrived, verdwaald: stats.lost, stands: stats.visits });
      localStorage.setItem('fc_cta_log', JSON.stringify(log));
    } catch (e) {}
  }
  function downloadLog() {
    let log = [];
    try { log = JSON.parse(localStorage.getItem('fc_cta_log') || '[]'); } catch (e) {}
    const cols = ['tijd', 'versie', 'dag', 'bezoekers', 'meters', 'niveau', 'podium', 'verdwaald', 'stands'];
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
  // QR code drawn on the canvas (lib/qrcode.js); without the library the link is shown as text
  const qrCache = {};
  function drawQR(data, x, y, size) {
    if (typeof qrcode !== 'function') return false;
    let q = qrCache[data];
    if (!q) {
      q = qrcode(0, 'M');
      q.addData(data);
      q.make();
      qrCache[data] = q;
    }
    const n = q.getModuleCount(), cell = size / (n + 4);
    g.fillStyle = '#fff';
    rr(x, y, size, size, 10);
    g.fill();
    g.fillStyle = '#2B1E4A';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(x + (c + 2) * cell, y + (r + 2) * cell, cell + 0.5, cell + 0.5);
    return true;
  }

  let dayStats = null,
    weekendSent = 0, // visitors needed this weekend (fewer = better)
    dayLog = [],
    weekendStart = 0,
    prevVerdict = null,
    tip = null; // idle screen: the open '?' explanation
  // Full meters make the festival grow, visibly (drawGrowth): at 50% and at 75%
  const GROW = {
    sfeer: ['confetti bij het podium!', 'het podium is een groot feest!'],
    stroom: ['de lichtjes branden!', 'spotlights op het podium!'],
    onderhoud: ['prullenbakken bij de stands!', 'bloembakken bij de ingang!'],
    veilig: ['stewards bij de ingang!', 'stewards bij de magneet!'],
  };
  let armed = false, // the current day counts (there was activity in it)
    dayStart = 0;
  const counting = () => phase === 'day' && armed;
  // The problem of the next day comes from the weakest meter: the festival feels what you neglected.
  const CONS = {
    onderhoud: ['Te weinig onderhoud', 'Er ligt modder op het terrein.'],
    veilig: ['Te weinig veiligheid', 'Geen stewards: de magneet duwt harder en verder.'],
    stroom: ['Te weinig elektriciteit', 'Stroomstoring: in het donker lopen bezoekers langzaam.'],
    sfeer: ['Te weinig sfeer', 'Er staat een rij die de doorgang blokkeert.'],
  };
  let testMeters = null; // tests only (window.__fc.sim)
  function consequence() {
    const weak = METERS.map(([k]) => k).reduce((a, k) => (meters[k] < meters[a] ? k : a));
    const [x, y] = freeSpot();
    if (weak === 'onderhoud') MUD.push({ x, y, rx: 110, ry: 44 });
    if (weak === 'veilig') MAGS.forEach((m) => (m.r = Math.round(m.r * 1.3)));
    if (weak === 'stroom') DARK.push({ x, y, rx: 130, ry: 70 });
    if (weak === 'sfeer') applyMod('queue');
    return { weak, t: CONS[weak][0], s: CONS[weak][1] };
  }
  function go(p, lvl) {
    const from = phase;
    phase = p;
    phaseT = 0;
    tip = null;
    if (p === 'day') {
      const newWeekend = from === 'attract' || from === 'end';
      if (newWeekend) {
        nextVariant(); // a new player: next version when rotating
        resetMeters();
        if (testMeters) Object.assign(meters, testMeters); // tests: start values of the meters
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
      const cons = day > 0 ? consequence() : null; // one new problem per day, from the weakest meter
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
      resetMeters();
      reset();
    }
  }

  let meters = {},
    made = [], // (kept for the result tab: no more choice cards)
    finishAt = 0,
    cause = 'voertuig',
    nightLen = 40;
  function resetCases() {
    usedCases = new Set();
    casePopAt = {};
    caseNext = (Math.random() * CASES.length) | 0;
  }
  function resetMeters() {
    meters = { onderhoud: 20, sfeer: 20, veilig: 20, stroom: 20 }; // the festival still has to be built
  }
  resetMeters();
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
    nightLen = 28 + Math.round(meters.crew * 0.24);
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
    pops = [];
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
          if (!p.auto && counting()) {
            stats.mag++;
            pop(m.x, m.y - m.r - 16, `${p.name} wordt omgeleid`, '#B6ABD3');
          }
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
          c.flash = T;
          // the case effect of this stand (Bar: Sendcloud, Schoonmaak: Alpheios, Stroomkast: Windpark, EHBO: Midpoint)
          const fx = CASES[MET[c.m].cs].fx;
          if (fx === 'boost') p.boostT = 1.5;
          if (fx === 'wind') p.windT = 1.0;
          if (fx === 'check') p.checkT = 0.6;
          if (fx === 'clean') p.sparkT = 0.8;
          if (!p.auto && counting()) {
            // a visitor at a stand builds the festival: that stand's meter goes up
            stats.visits++;
            const was = meters[c.m];
            meters[c.m] = Math.min(100, meters[c.m] + STAND_GAIN);
            for (const lim of [50, 75])
              if (was < lim && meters[c.m] >= lim) pop(W / 2, 140, `${MET[c.m].n} ${lim}%: ${GROW[c.m][lim === 50 ? 0 : 1]}`, MET[c.m].col);
            // the case of this stand: its effect is the same in every version; from C on with the client's name
            const cs = CASES[MET[c.m].cs];
            usedCases.add(MET[c.m].cs);
            pop(c.x, c.y - c.r - 24, `${MET[c.m].stand} ${p.taken.size}/3 · ${MET[c.m].n} +${STAND_GAIN} · ${showCaseLine() ? `${cs.n}: ${cs.w}` : cs.w}`, MET[c.m].col);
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
        if (!p.auto && counting()) {
          stats.lost++;
          pop(p.x, H - 40, `${p.name} is verdwaald`, '#FF8A7A');
        }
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
    } else if (fences.length < MAX_FENCES && y > 150) {
      const f = { x, y, hw: 70, hh: 12, a: 0, born: T };
      fences.push(f);
      sel = f;
      drag = { f, dx: 0, dy: 0 };
    } else if (fences.length >= MAX_FENCES)
      say('Alle hekken staan', 'Verplaats er een, of sleep er een uit het veld', 1.8);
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
        if (counting()) {
          stats.lost++;
          pop(walking.x, walking.y, `${walking.name} zat vast en is verdwaald`, '#FF8A7A');
        }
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
      // no meters, no points, no results, until a block is placed. Without fences they get lost, which invites to help.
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
  const meterAvg = () => Math.round(METERS.reduce((a, [k]) => a + meters[k], 0) / METERS.length);
  const END_S = () => (CTA === 'E' ? 25 : CTA === 'D' ? 18 : 14); // end screen: longer with the recap / QR code
  let lastResult = null;
  try {
    lastResult = JSON.parse(localStorage.getItem('fc_last') || 'null');
  } catch (e) {}
  // Feedback after a day: how many visitors were needed before one went past all 3 stands to the finish.
  // Goed: at most 4 · Matig: 5-8 · Kan beter: 9 or more (a perfect route still needs 3-4: visitors keep coming).
  function verdict(r) {
    const n = r.sent || 0;
    if (n <= 4) return { k: 'goed', t: 'Goed gedaan', tip: `Gelukt met ${n} bezoeker${n > 1 ? 's' : ''}!`, col: '#2E9E5B' };
    if (n <= 8) return { k: 'matig', t: 'Matig', tip: `Gelukt met ${n} bezoekers. Bouw je route eerst af, dan lukt het sneller.`, col: '#D99A1E' };
    return { k: 'beter', t: 'Kan beter', tip: `Pas na ${n} bezoekers. Leid de route langs alle 3 stands voordat er veel bezoekers zijn.`, col: C.red };
  }
  function finish() {
    logDay();
    lastResult = {
      day: LV.name,
      sent: stats.sent,
      meters: { ...meters },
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
      g.save();
      g.translate(o.x, o.y);
      g.rotate(o.a);
      g.fillStyle = 'rgba(0,0,0,.18)';
      rr(-o.hw + 4, -o.hh + 6, o.hw * 2, o.hh * 2, 8);
      g.fill();
      g.fillStyle = o.col;
      rr(-o.hw, -o.hh, o.hw * 2, o.hh * 2, o.hh > 12 ? 10 : 4);
      g.fill();
      if (o.mover) {
        g.fillStyle = '#2B1E4A';
        for (const wx of [-o.hw + 10, o.hw - 22])
          for (const wy of [-o.hh - 4, o.hh - 2]) g.fillRect(wx, wy, 12, 6);
        g.fillStyle = '#19B3A6';
        rr(-o.hw + 6, -o.hh + 5, o.hw - 4, o.hh * 2 - 10, 5);
        g.fill();
        text(o.n, o.hw * 0.35, 1, 13, C.ink, 800, 'center', o.hw * 1.1);
      } else if (o.hh > 12) text(o.n, 0, 1, 17, '#fff', 800, 'center', o.hw * 2 - 10);
      g.restore();
    }
    for (const w of SIDE_WALLS) {
      g.fillStyle = '#4B3B78';
      g.fillRect(w.x - w.hw, 80, w.hw * 2, H - 80);
      g.fillStyle = '#6A55A6';
      for (let y = 96; y < H; y += 44) g.fillRect(w.x - w.hw, y, w.hw * 2, 6);
    }
    // night spots, drawn small; at night only visible in the light
    for (const c of CPS) {
      // a stand: dark tile with a border and name in the colour of its meter; lights up when a visitor passes.
      // Dark tile, no salmon/white: the camera sees paper blocks as salmon and white, a block on top must stand out.
      const lit = T - c.flash < 1.2,
        M = MET[c.m],
        S = c.r + 10;
      // no coloured fill when lit: a bright square could be seen by the camera as a block. Only a thin ring expands.
      g.fillStyle = 'rgba(24,16,48,.32)';
      rr(c.x - S, c.y - S, S * 2, S * 2, 14);
      g.fill();
      if (lit) {
        const k = (T - c.flash) / 1.2;
        g.strokeStyle = M.col;
        g.globalAlpha = 1 - k;
        g.lineWidth = 3;
        rr(c.x - S - k * 22, c.y - S - k * 22, (S + k * 22) * 2, (S + k * 22) * 2, 14 + k * 8);
        g.stroke();
        g.globalAlpha = 1;
      }
      g.strokeStyle = M.col;
      g.lineWidth = 4;
      g.setLineDash([10, 8]);
      rr(c.x - S, c.y - S, S * 2, S * 2, 14);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = M.col;
      g.beginPath();
      g.arc(c.x, c.y + 8, 16, 0, 7);
      g.fill();
      rr(c.x - S + 6, c.y - S + 6, S * 2 - 12, 26, 9);
      g.fillStyle = M.col;
      g.fill();
      text(M.stand, c.x, c.y - S + 19, 15, c.m === 'veilig' ? C.ink : '#fff', 800, 'center', S * 2 - 18);
    }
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
      ...CPS.map((c) => ({ x: c.x + c.r + 6, y: c.y - c.r - 6, t: `${MET[c.m].stand}`, s: `Een stand. Elke bezoeker die hier langskomt, vult de meter ${MET[c.m].n}. Breng een bezoeker langs alle 3 de stands naar de finish.` })),
      ...MAGS.map((m) => ({ x: m.x - 30, y: m.y - 30, t: 'Magneet', s: 'Duwt bezoekers opzij en stuurt ze een andere kant op. Bouw er een route omheen.' })),
      { x: OBST[0].x + OBST[0].hw - 4, y: OBST[0].y - OBST[0].hh - 4, t: 'Obstakel', s: 'Bezoekers botsen ertegen en lopen eromheen.' },
      { x: W - 40, y: 106, t: 'Festivalmeters', s: 'Elke stand vult zijn eigen meter. Volle meters laten het festival groeien; de zwakste meter geeft de volgende dag een probleem.' },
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
      // name label with one coloured dot per stand this visitor already visited
      const lbl = p.name,
        dots = CPS.filter((c) => p.taken.has(c.k));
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
  // versions B-E: the case name in a small dark label under each stand
  function drawCaseTags() {
    if (!showCaseName()) return; // version A: no cases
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
  // What the full meters add to the field (no white or grey: the camera would see it as a block)
  function drawGrowth() {
    const sf = meters.sfeer,
      st = meters.stroom,
      on = meters.onderhoud,
      vl = meters.veilig;
    // Elektriciteit 75%: spotlights from the stage (coloured, translucent)
    if (st >= 75)
      for (let i = 0; i < 3; i++) {
        const a = Math.sin(T * 1.2 + i * 2) * 0.35,
          x0 = STAGE.x + 40 + i * 75,
          y0 = STAGE.y + 4;
        g.fillStyle = ['rgba(224,51,122,.16)', 'rgba(25,179,166,.16)', 'rgba(255,201,74,.16)'][i];
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x0 + Math.sin(a - 0.18) * 260, y0 - Math.cos(a - 0.18) * 260);
        g.lineTo(x0 + Math.sin(a + 0.18) * 260, y0 - Math.cos(a + 0.18) * 260);
        g.closePath();
        g.fill();
      }
    // Onderhoud 50%: bins next to the stands; 75%: flower boxes at the entrance
    if (on >= 50)
      for (const c of CPS) {
        const bx = c.x - c.r - 20,
          by = c.y + c.r - 4;
        g.fillStyle = '#5B3FA0';
        rr(bx - 8, by - 10, 16, 20, 4);
        g.fill();
        g.fillStyle = '#8C6BC8';
        g.fillRect(bx - 9, by - 12, 18, 4);
      }
    if (on >= 75)
      for (const dx of [-110, 110]) {
        g.fillStyle = '#7A4A2A';
        rr(GATE.x + dx - 30, 150, 60, 16, 5);
        g.fill();
        for (let i = 0; i < 5; i++) {
          g.fillStyle = ['#E0337A', '#FFC94A', '#8C6BC8', '#E0337A', '#19B3A6'][i];
          g.beginPath();
          g.arc(GATE.x + dx - 22 + i * 11, 148, 5, 0, 7);
          g.fill();
        }
      }
    // Veiligheid 50%: stewards at the entrance; 75%: also at the magnet
    const steward = (x, y) => {
      g.fillStyle = '#FFC94A';
      rr(x - 7, y - 6, 14, 14, 4);
      g.fill();
      g.fillStyle = '#E8453C';
      g.fillRect(x - 7, y - 1, 14, 3);
      g.fillStyle = '#F3C9A4';
      g.beginPath();
      g.arc(x, y - 11, 5.5, 0, 7);
      g.fill();
    };
    if (vl >= 50) {
      steward(GATE.x - 80, 170);
      steward(GATE.x + 80, 170);
    }
    if (vl >= 75) for (const m of MAGS) steward(m.x - m.r * 0.7, m.y - m.r * 0.7);
    // Sfeer 50%: confetti over the stage; 75%: lots of it
    if (sf >= 50) {
      const n = sf >= 75 ? 46 : 18;
      for (let i = 0; i < n; i++) {
        const x = STAGE.x + 10 + ((i * 53 + T * 30 * (1 + (i % 3))) % (STAGE.w - 20)),
          y = STAGE.y - 70 + ((i * 37 + T * 60 * (1 + (i % 2))) % (STAGE.h + 60));
        g.fillStyle = ['#E0337A', '#FFC94A', '#19B3A6', '#8C6BC8'][i % 4];
        g.save();
        g.translate(x, y);
        g.rotate(T * 3 + i);
        g.fillRect(-3, -2, 6, 4);
        g.restore();
      }
    }
  }
  function drawMeters() {
    rr(16, 62, W - 32, 30, 12);
    g.fillStyle = 'rgba(43,30,74,.78)';
    g.fill();
    METERS.forEach(([k, name, col], i) => {
      // each meter in the colour of its stand, with its name (no emoji)
      const x0 = 26 + i * 188,
        v = meters[k] / 100;
      g.fillStyle = col;
      g.beginPath();
      g.arc(x0 + 7, 77, 6, 0, 7);
      g.fill();
      text(name, x0 + 17, 78, 14, C.paper, 700, 'left', 84);
      rr(x0 + 104, 72, 72, 12, 6);
      g.fillStyle = 'rgba(255,255,255,.18)';
      g.fill();
      if (v > 0) {
        rr(x0 + 104, 72, 72 * v, 12, 6);
        g.fillStyle = col;
        g.fill();
      }
    });
  }
  function drawHud() {
    rr(16, 14, W - 32, 44, 14);
    g.fillStyle = 'rgba(43,30,74,.86)';
    g.fill();
    drawMeters();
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
      // goal: one visitor past all 3 stands to the finish; the dots show the best walker so far
      const best = people.filter((q) => !q.auto && q.st === 'walk').reduce((a, q) => Math.max(a, q.taken.size), 0),
        done = stats.fill[2] >= 1;
      text('Doel', W / 2 - 82, 37, 18, C.paper, 700, 'right');
      CPS.forEach((c, i) => {
        g.fillStyle = done || i < best ? MET[c.m].col : 'rgba(255,255,255,.2)';
        g.beginPath();
        g.arc(W / 2 - 64 + i * 20, 37, 7, 0, 7);
        g.fill();
      });
      text('→ 🏁', W / 2 + 4, 37, 18, done ? '#7BD389' : C.sun, 800, 'left');
      text(
        !TOUCH_FENCES ? `Blokken ${window.CAM ? CAM.wallList().length : 0}` : `Hekken ${MAX_FENCES - fences.length}/${MAX_FENCES}`,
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
    rr(60, H - 74, W - 120, 50, 14);
    g.fillStyle = 'rgba(43,30,74,.88)';
    g.fill();
    g.globalAlpha = k;
    text(
      TOUCH_FENCES ? 'Tik op het veld en help de bezoekers naar de finish 🏁' : 'Leg een blok en help de bezoekers naar de finish 🏁',
      W / 2,
      H - 49,
      18,
      C.sun,
      800,
      'center',
      W - 150,
    );
    g.globalAlpha = 1;
    drawTips();
  }
  // End of the weekend (after Sunday): the festival is built. Short summary + the call-to-action, then idle again.
  // Festival levels by how many visitors you needed in the whole weekend (fewer = better): the 'range' of what you built
  const TIERS = [
    [0, 'Topfestival'],
    [13, 'Groot festival'], // Topfestival: every day 'goed' (at most 4 visitors a day)
    [19, 'Stadsfestival'],
    [25, 'Dorpsfeest'],
    [33, 'Buurtfeestje'],
  ];
  const TIER_MAX = 40;
  const tierOf = (n) => TIERS.reduce((a, t, i) => (n >= t[0] ? i : a), 0);
  function drawEnd() {
    g.fillStyle = 'rgba(18,14,31,.55)';
    g.fillRect(0, 0, W, H);
    const x = 60,
      w = W - 120,
      recap = showCaseRecap(),
      hasCta = CTA === 'E',
      ctaH = 210,
      bh = 366 + (recap ? 236 : 0) + (hasCta ? ctaH + 24 : 96),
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
    // versions D and E: a look back at the cases the stands were (the ones visitors reached first)
    const ly = y + 212;
    if (recap) {
      text('De stands waren echte cases van Enversed Studios', W / 2, ly, 20, C.sun, 800, 'center', w - 60);
      const shown = [...usedCases];
      for (const k of CASES.keys()) if (!shown.includes(k)) shown.push(k);
      shown.slice(0, 4).forEach((k, i) => {
        const yy = ly + 32 + i * 46,
          c = CASES[k];
        text(`${c.n} · ${c.w}`, x + 50, yy, 18, usedCases.has(k) ? C.paper : '#B6ABD3', 800, 'left', w - 100);
        text(c.r, x + 50, yy + 20, 15, '#D9D0F0', 500, 'left', w - 100);
      });
    }
    // per day: visitors needed and the verdict; then the festival meters
    const my = recap ? ly + 32 + 4 * 46 + 14 : y + 226;
    dayLog.forEach((d, i) => {
      const cx = x + 40 + i * ((w - 80) / 3),
        cw = (w - 80) / 3 - 12;
      text(d.day, cx + cw / 2, my - 6, 16, C.paper, 700, 'center', cw);
      text(`${d.sent} bezoeker${d.sent > 1 ? 's' : ''} · ${d.vd.t}`, cx + cw / 2, my + 18, 14, d.vd.col === C.red ? '#FF8A7A' : d.vd.k === 'goed' ? '#7BD389' : C.sun, 700, 'center', cw);
    });
    // the meters, compact (2 x 2)
    METERS.forEach(([k, name, col], i) => {
      const cx = x + 40 + (i % 2) * ((w - 80) / 2),
        yy = my + 58 + Math.floor(i / 2) * 34,
        cw = (w - 80) / 2 - 20;
      text(name, cx, yy, 16, C.paper, 700, 'left', 110);
      rr(cx + 118, yy - 7, cw - 170, 14, 7);
      g.fillStyle = 'rgba(255,255,255,.15)';
      g.fill();
      rr(cx + 118, yy - 7, (cw - 170) * (meters[k] / 100), 14, 7);
      g.fillStyle = col;
      g.fill();
      text(`${meters[k]}%`, cx + cw, yy, 16, C.paper, 800, 'right', 50);
    });
    if (hasCta) drawCta(x + 30, my + 140, w - 60, ctaH - 16);
    const left = Math.max(0, Math.ceil(END_S() - phaseT));
    text(`Over ${left} s gaan de poorten weer open`, W / 2, y + bh - 30, 17, '#B6ABD3', 600, 'center', w - 60);
  }

  // Version E: a QR code to the cases of Enversed Studios on the end screen
  function drawCta(x, y, w, h) {
    rr(x, y, w, h, 18);
    g.fillStyle = '#3A2F5E';
    g.fill();
    const qs = h - 36,
      qx = x + w - qs - 18,
      tw = w - qs - 60;
    const tx = (t, ty, size, col, wt = 500) =>
      lines(t, tw, size, wt).forEach((l, i) => text(l, x + 24 + tw / 2, ty + i * size * UI * 1.3, size, col, wt, 'center', tw));
    tx('Benieuwd naar de echte cases?', y + 40, 22, C.sun, 800);
    tx('Scan de code en bekijk wat Enversed Studios voor Sendcloud, Alpheios, Windpark Krammer en Midpoint Brabant maakte.', y + 92, 16, '#F4EEFF');
    if (!drawQR(ctaLink(), qx, y + 18, qs)) tx(CTA_URL, y + 170, 14, '#B6ABD3');
  }

  function frame() {
    g.clearRect(0, 0, W, H);
    drawTerrain();
    drawLights(meters.stroom >= 50); // Elektriciteit 50%: the string lights burn
    for (const p of people) drawPerson(p);
    drawGrowth();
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
    // test version (A–E), small and faint in the bottom-right corner on the side wall, for the field test
    text(CTA, W - 9, H - 16, 13, 'rgba(214,204,240,.55)', 800);
    if (calibrating) g.drawImage(camLayer, 0, 0); // calibration screens on top of everything
  }
  // ---- Tabs: Spelen / Uitleg / Resultaat (the game pauses while a panel is open) ----
  const panel = document.getElementById('panel');
  let tab = 'spelen';
  const esc = (t) =>
    String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function uitlegHTML() {
    const stands = METERS.map(([, n, col, st]) => `<li><b style="color:${col}">${st}</b> vult de meter <b>${n}</b>.</li>`).join('');
    return `<h2>Jij bent de crewleider</h2>
  <p>Het festival moet nog opgebouwd worden. In drie dagen (vrijdag, zaterdag, zondag) komen er bezoekers binnen bij de <b>ingang</b>.
  ${TOUCH_FENCES ? 'Tik op het veld voor een <b>hek</b>' : 'Leg <b>blokken</b> op het scherm: dat zijn je hekken'}. Bezoekers ketsen erop af,
  zo bouw je een route.</p>
  <ol><li>Een dag is klaar zodra <b>één bezoeker</b> langs alle 3 de <b>stands</b> naar de <b>finish</b> 🏁 bij het hoofdpodium is gelopen. Hoe minder bezoekers je daarvoor nodig hebt, hoe beter.</li>
  <li>Elke stand vult zijn eigen <b>meter</b>: elke bezoeker die langskomt, laat die meter stijgen.</li>
  <li>Een <b>magneet</b> duwt bezoekers opzij en stuurt ze een andere kant op. Bouw er een route omheen.</li>
  <li>Na elke dag gaat het spel meteen door met de volgende dag. Elke dag komt er één probleem bij, van je zwakste meter.</li></ol>
  <h3>De stands en meters</h3><ul>${stands}</ul>
  <p>Hoe voller een meter, hoe meer het festival groeit: bij 50% en 75% verandert het terrein (confetti, lichtjes en spotlights, prullenbakken en bloembakken, stewards).
  De <b>zwakste meter</b> bepaalt het probleem van de volgende dag: te weinig onderhoud geeft modder, te weinig veiligheid een sterkere magneet, te weinig elektriciteit een stroomstoring en te weinig sfeer een rij die in de weg staat.</p>
  <p>Na zondag zie je hoeveel bezoekers je het hele weekend nodig had: van Topfestival (weinig) tot Buurtfeestje (veel).</p>
  <button class="go" data-go="spelen">Spelen</button>`;
  }
  function resultHTML() {
    const r = lastResult;
    if (!r)
      return `<h2>Nog geen resultaat</h2><p>Speel eerst een festivaldag; daarna zie je hier hoe het ging.</p><button class="go" data-go="spelen">Spelen</button>`;
    const vd = verdict(r);
    const bar = (k, n, col) =>
      !r.meters || r.meters[k] == null ? '' : `<div class="row"><span><i class="dot" style="background:${col}"></i> ${n}</span><b>${r.meters[k]}%</b></div><div class="bar"><i style="width:${r.meters[k]}%;background:${col}"></i></div>`;
    return `<h2>${esc(r.day)}</h2><div class="big">${r.sent ?? '–'} bezoekers nodig</div>
  <p class="verdict ${vd.k}">${vd.t}</p><p class="tip">${esc(vd.tip)}</p>
  <div class="row"><span>Bezoekers nodig</span><b>${r.sent ?? '–'}</b></div>
  <div class="row"><span>Bij de finish</span><b>${r.arrived}</b></div>
  <div class="row"><span>Verdwaald</span><b>${r.lost}</b></div>
  ${r.mag ? `<div class="row"><span>Omgeleid door een magneet</span><b>${r.mag}</b></div>` : ''}
  ${r.meters ? `<h3>Festivalmeters</h3>${METERS.map(([k, n, col]) => bar(k, n, col)).join('')}` : ''}
  ${showCaseRecap() ? `<h3>De stands waren echte cases van Enversed Studios</h3><ul>${CASES.map((c) => `<li><b>${esc(c.n)}</b> (${esc(c.w)}): ${esc(c.r)}</li>`).join('')}</ul>` : ''}
  <button class="go" data-go="spelen">Verder spelen</button>`;
  }
  function showTab(t) {
    tab = t;
    document
      .querySelectorAll('#tabs button')
      .forEach((b) => b.setAttribute('aria-selected', b.dataset.t === t));
    if (t === 'spelen') {
      panel.hidden = true;
      lastInput = T;
    } else {
      panel.innerHTML = t === 'uitleg' ? uitlegHTML() : resultHTML();
      panel.hidden = false;
      panel.scrollTop = 0;
    }
  }
  document.getElementById('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) showTab(b.dataset.t);
  });
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (b) showTab(b.dataset.go);
  });
  // One frame, called by Phaser from FestivalScene.update(): game rules (only on the Spelen tab), then drawing into `view`.
  // Fixed small steps: visitors move and bounce the same on a slow computer (a slow frame is caught up in steps of
  // at most 1/60 s instead of one big jump, which made visitors stutter and sometimes slip through a block).
  const STEP = 1 / 60;
  function tick(dt) {
    if (tab === 'spelen') {
      let rest = Math.min(0.1, Math.max(0, dt));
      while (rest > 1e-6) {
        const s = Math.min(STEP, rest);
        update(s);
        rest -= s;
      }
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
      meters,
      cause,
      made,
      card: null,
      obst: OBST.map((o) => o.n),
      mud: MUD.length,
      fences: MAX_FENCES,
      choices: CHOICES.map((c) => c.t),
      spots: SPOTS.map((s) => s.t),
    }),
    step: (dt) => update(dt),
    // test: play day li with these fences until that day is over; returns its stats (cpf: which stands were reached)
    sim: (li, fs, secs = 240, mt = null) => {
      go('attract');
      testMeters = mt;
      go('day', li);
      testMeters = null;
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
    play: (li, mt = null) => {
      go('attract');
      testMeters = mt;
      go('day', li);
      testMeters = null;
    },
    pp: () => people.map((p) => [Math.round(p.x), Math.round(p.y), p.st]),
    poke: () => {
      lastInput = T;
    },
    state: () => ({
      day: L,
      meters: { ...meters },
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
