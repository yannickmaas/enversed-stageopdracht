/*
 * Festivalcrew – samengevoegd concept
 * De game: festivaldagen, bezoekers, hekken, checkpoints, magneten, meldingen, meters en de tabbladen.
 * Gebruikt window.CAM uit js/camera.js als die er is; zonder camera werkt alles met touch of muis.
 */
(() => {
  const cv = document.getElementById('c'),
    g = cv.getContext('2d'),
    W = 792,
    H = 1152;
  // paper blocks seen by the camera are fences too (same collision); with the camera on, the field ignores touch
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
  const NIGHT_S = 40,
    IDLE_S = 25,
    NEXT_PAUSE = 2,
    STUCK_S = 10; // day: visitors spawn every 2 seconds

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
      vehicle: 'de foodtruck',
      gate: { x: 396, y: 118 },
      gates: [396],
      stage: { x: 16, y: 952, w: 230, h: 160 },
      obst: [
        { n: 'Foodtruck', x: 430, y: 420, hw: 110, hh: 46, a: 0, col: '#3E8ED0' },
        { n: 'Hek', x: 250, y: 660, hw: 140, hh: 9, a: 0.22, col: '#9A5B34' },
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
        [396, 300],
        [510, 640],
        [500, 880],
      ],
      mags: [[660, 590, 150]],
    },
    {
      name: 'Zaterdag',
      fences: 3,
      goal: 4,
      vehicle: 'de golfkar van de crew',
      gate: { x: 300, y: 118 },
      gates: [300],
      stage: { x: 546, y: 952, w: 230, h: 160 },
      obst: [
        { n: 'Foodtruck', x: 380, y: 390, hw: 120, hh: 44, a: 0, col: '#3E8ED0' },
        { n: 'Hek', x: 560, y: 640, hw: 130, hh: 9, a: -0.25, col: '#9A5B34' },
        { n: 'Toiletten', x: 130, y: 780, hw: 58, hh: 70, a: 0, col: '#8C6BC8' },
        { n: 'Merch', x: 660, y: 320, hw: 58, hh: 40, a: 0, col: '#E0337A' },
        { n: 'Bar', x: 330, y: 870, hw: 66, hh: 40, a: 0, col: '#F26B3A' },
        {
          n: 'Golfkar',
          x: 200,
          y: 540,
          hw: 46,
          hh: 26,
          a: 0,
          col: '#FFD34D',
          mover: { x0: 110, x1: 680, v: 130 },
        },
      ],
      mud: [{ x: 620, y: 800, rx: 110, ry: 44 }],
      path: [
        [300, 118],
        [300, 520],
        [200, 700],
        [440, 860],
        [600, 960],
      ],
      gen: { x: 100, y: 293 },
      fuse: { x: 720, y: 900 },
      cable: [
        [100, 300],
        [330, 560],
        [560, 610],
        [720, 900],
      ],
      spots: {
        sporen: [300, 556],
        kabel: [560, 610],
        zekering: [720, 900],
        jerrycan: [100, 300],
        lampen: [640, 1010],
      },
      cps: [
        [300, 300],
        [230, 620],
        [440, 820],
      ],
      mags: [[310, 620, 140]],
    },
    {
      name: 'Zondag',
      fences: 2,
      goal: 6,
      vehicle: 'de golfkar van de crew',
      gate: { x: 396, y: 118 },
      gates: [396],
      stage: { x: 281, y: 960, w: 230, h: 150 },
      obst: [
        { n: 'Foodtruck', x: 200, y: 380, hw: 100, hh: 42, a: -0.12, col: '#3E8ED0' },
        { n: 'Foodtruck', x: 600, y: 380, hw: 100, hh: 42, a: 0.12, col: '#3E8ED0' },
        { n: 'Hek', x: 396, y: 560, hw: 120, hh: 9, a: 0, col: '#9A5B34' },
        { n: 'Toiletten', x: 80, y: 760, hw: 54, hh: 70, a: 0, col: '#8C6BC8' },
        { n: 'Bar', x: 712, y: 760, hw: 58, hh: 44, a: 0, col: '#F26B3A' },
        {
          n: 'Golfkar',
          x: 400,
          y: 720,
          hw: 46,
          hh: 26,
          a: 0,
          col: '#FFD34D',
          mover: { x0: 150, x1: 650, v: 160 },
        },
      ],
      mud: [{ x: 396, y: 860, rx: 150, ry: 40 }],
      path: [
        [396, 118],
        [396, 460],
        [600, 620],
        [396, 800],
        [396, 960],
      ],
      gen: { x: 712, y: 243 },
      fuse: { x: 180, y: 910 },
      cable: [
        [712, 250],
        [520, 470],
        [300, 650],
        [180, 910],
      ],
      spots: {
        sporen: [520, 470],
        kabel: [300, 650],
        zekering: [180, 910],
        jerrycan: [712, 250],
        lampen: [470, 1020],
      },
      cps: [
        [396, 300],
        [520, 600],
        [396, 820],
      ],
      mags: [
        [600, 880, 150],
        [120, 500, 130],
      ],
    },
    {
      name: 'Maandag',
      goal: 7,
      cps: [
        [396, 410],
        [550, 690],
        [560, 900],
      ],
    },
    {
      name: 'Dinsdag',
      goal: 8,
      cps: [
        [396, 470],
        [530, 735],
        [520, 920],
      ],
    },
  ];
  // Checkpoints work as in People Manager: every checkpoint a visitor passes fills them up.
  // 0 checkpoints = leeg, 1-2 = halfvol, all 3 = vol. Points at the stage by state.
  const R_CP = 42,
    FILL_NAMES = ['leeg', 'halfvol', 'vol'],
    FILL_PTS = [1, 5, 20];
  // Magnets (as in People Manager): pull visitors within range, harder the closer; within `core` px they are caught (= lost).
  const MAGNET = { pull: 520, core: 24, suck: 0.6 };
  let L = 0,
    LV,
    GATE,
    nextGate = null,
    STAGE,
    OBST,
    MUD,
    SPOTS,
    MAX_FENCES;
  let addedTerrain = [];
  let CPS = [],
    MAGS = [];
  function setLevel(i) {
    const day = LEVELS[i];
    const field = LEVELS[0];
    L = i;
    LV = { ...field, name: day.name, goal: day.goal, cps: day.cps };
    CPS = LV.cps.map(([x, y], k) => ({ x, y, k, flash: -9 }));
    MAGS = LV.mags.map(([x, y, r]) => ({ x, y, r }));
    GATE = LV.gate;
    STAGE = LV.stage;
    MAX_FENCES = LV.fences;
    MUD = [
      ...LV.mud,
      ...addedTerrain.filter((item) => item.kind === 'mud').map((item) => item.value),
    ].map((m) => ({ ...m }));
    OBST = [
      ...LV.obst,
      ...addedTerrain.filter((item) => item.kind === 'obstacle').map((item) => item.value),
    ].map((o) => ({
      ...o,
      mover: o.mover ? { ...o.mover } : null,
    }));
    SPOTS = Object.entries(LV.spots).map(([id, [x, y]]) => ({ id, x, y, ...SPOT_TXT[id] }));
  }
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
    banner = null,
    outageBannerShown = false;

  function reset() {
    pops = [];
    banner = null;
    outageBannerShown = false;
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
    resetCrew();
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
    };
  }
  function go(p, lvl) {
    const previousPhase = phase;
    phase = p;
    phaseT = 0;
    if (p === 'day') {
      const nextLevel = lvl ?? L;
      if (
        previousPhase === 'attract' ||
        (previousPhase === 'result' && passed() && L === LEVELS.length - 1 && nextLevel === 0)
      )
        addedTerrain = [];
      setLevel(nextLevel);
      reset();
      pickGate();
      lastInput = T;
      say(
        `${LV.name}: dagdienst`,
        `Bezoekers blijven komen. Leid er ${LV.goal} naar het hoofdpodium.`,
        3,
      );
    }
    if (p === 'attract') {
      addedTerrain = [];
      setLevel(0);
      reset();
    }
  }

  // ---- Festivalcrew: decisions between visitors. Every choice moves the meters, can change the terrain,
  // and the last choice with a power risk decides what caused tonight's outage ----
  const CARD_S = 9; // seconds to choose; no choice = the second option ("let it happen")
  const METERS = [
    ['sfeer', '🎉', 'Sfeer'],
    ['veilig', '🦺', 'Veiligheid'],
    ['schoon', '🧹', 'Netheid'],
    ['crew', '⚡', 'Crew'],
  ];
  const CARDS = [
    {
      t: 'Regenbui op komst',
      o: [
        { l: 'Rijplaten leggen', fx: { crew: -8, schoon: 6 }, note: 'Het pad blijft begaanbaar' },
        {
          l: 'Niets doen',
          fx: { schoon: -10 },
          mod: 'mud',
          cause: 'regen',
          note: 'Er ontstaat modder op het terrein',
        },
      ],
    },
    {
      t: 'Lange rij bij de bar',
      o: [
        {
          l: 'Extra bar openen',
          fx: { sfeer: 6, crew: -6 },
          mod: 'bar',
          note: 'Er staat een extra bar op het terrein',
        },
        {
          l: 'Rij laten staan',
          fx: { sfeer: -8 },
          mod: 'queue',
          note: 'De rij blokkeert een stuk van het terrein',
        },
      ],
    },
    {
      t: 'Foodtruck zonder stroom',
      o: [
        {
          l: 'Extra aggregaat',
          fx: { sfeer: 5, crew: -4 },
          mod: 'agg',
          cause: 'aggregaat',
          note: 'Er staat een aggregaat op het terrein',
        },
        { l: 'Truck sluiten', fx: { sfeer: -6 }, note: 'Geen eten bij de foodtruck' },
      ],
    },
    {
      t: 'Te druk voor het podium',
      o: [
        {
          l: 'Beveiliging inzetten',
          fx: { veilig: 8, crew: -6 },
          mod: 'fence',
          note: 'Je krijgt een extra hek',
        },
        {
          l: 'Laten gaan',
          fx: { veilig: -10 },
          mod: 'crowd',
          note: 'Publiek neemt een deel van het podium in',
        },
      ],
    },
    {
      t: 'Toiletten verstopt',
      o: [
        {
          l: 'Dixi’s erbij zetten',
          fx: { schoon: 8, crew: -3 },
          mod: 'dixi',
          note: 'Er staan extra dixi’s op het terrein',
        },
        { l: 'Bordje “defect”', fx: { schoon: -10, sfeer: -3 }, note: 'Bezoekers zijn er niet blij mee' },
      ],
    },
    {
      t: 'Bevoorrading loopt achter',
      o: [
        {
          l: 'Golfkar inzetten',
          fx: { crew: 6 },
          mod: 'cart',
          cause: 'golfkar',
          note: 'Er rijdt een golfkar over het terrein',
        },
        { l: 'Alles sjouwen', fx: { crew: -10 }, note: 'De crew raakt moe' },
      ],
    },
    {
      t: 'Lichtshow wil meer stroom',
      o: [
        { l: 'Extra lampen aan', fx: { sfeer: 10 }, note: 'De show wordt spectaculair' },
        { l: 'Normaal laten', fx: { sfeer: -4 }, note: 'Een rustigere show' },
      ],
    },
  ];
  const TERRAIN_CARD_SOURCE = CARDS.find((c) => c.t === 'Lange rij bij de bar');
  const TERRAIN_CARD = {
    ...TERRAIN_CARD_SOURCE,
    t: 'Doel bereikt! Kies één obstakel',
  };
  const GOAL_TERRAIN_OPTIONS = {
    bar: {
      l: 'Voeg één extra bar toe',
      fx: { sfeer: 6, crew: -6 },
      mod: 'bar',
      note: 'Er staat een extra bar op het terrein',
    },
    queue: {
      l: 'Voeg één wachtrij toe',
      fx: { sfeer: -8 },
      mod: 'queue',
      note: 'De rij blokkeert een stuk van het terrein',
    },
    mud: {
      l: 'Maak één modderplas',
      fx: { schoon: -10 },
      mod: 'mud',
      note: 'Er ligt een modderplas op het terrein',
    },
    cart: {
      l: 'Plaats één golfkar',
      fx: { crew: 6 },
      mod: 'cart',
      cause: 'golfkar',
      note: 'Er rijdt een golfkar over het terrein',
    },
  };
  const MOD_LABELS = {
    bar: 'Extra bar',
    queue: 'Wachtrij',
    mud: 'Modderplas',
    cart: 'Golfkar',
    agg: 'Aggregaat',
    dixi: 'Dixi’s',
    fence: 'Extra hek',
    crowd: 'Publiek',
  };
  const GOAL_TERRAIN_OPTIONS_BY_DAY = [
    ['bar', 'queue'],
    ['mud', 'cart'],
    ['cart', 'bar'],
    ['mud', 'queue'],
    ['cart', 'mud'],
  ];
  function createGoalCard() {
    return {
      c: {
        ...TERRAIN_CARD,
        o: GOAL_TERRAIN_OPTIONS_BY_DAY[L].map((option) => ({ ...GOAL_TERRAIN_OPTIONS[option] })),
      },
      t: 0,
      goal: true,
    };
  }
  let meters = {},
    card = null,
    cause = 'voertuig',
    nightLen = 40,
    made = [],
    goalObstacleApplied = false;
  function resetCrew() {
    meters = { sfeer: 50, veilig: 50, schoon: 50, crew: 50 };
    card = null;
    cause = 'voertuig';
    made = [];
    goalObstacleApplied = false;
  }
  const MOD_HALF_EXTENTS = {
    mud: [78, 32],
    bar: [58, 36],
    queue: [80, 15],
    agg: [46, 30],
    dixi: [40, 32],
    cart: [46, 26],
  };
  function freeSpot(mod, angle = 0) {
    const [hw, hh] = MOD_HALF_EXTENTS[mod] || [80, 80],
      halfW = Math.abs(Math.cos(angle)) * hw + Math.abs(Math.sin(angle)) * hh,
      halfH = Math.abs(Math.sin(angle)) * hw + Math.abs(Math.cos(angle)) * hh,
      minX = 90 + halfW,
      maxX = W - 90 - halfW,
      minY = 230 + halfH,
      maxY = STAGE.y - 70 - halfH;
    const separated = (x, y, ox, oy, otherHW, otherHH) =>
      Math.abs(x - ox) >= halfW + otherHW + 12 || Math.abs(y - oy) >= halfH + otherHH + 12;
    const isClear = (x, y) =>
      OBST.every((o) => {
        const a = o.a || 0,
          otherHW = Math.abs(Math.cos(a)) * o.hw + Math.abs(Math.sin(a)) * o.hh,
          otherHH = Math.abs(Math.sin(a)) * o.hw + Math.abs(Math.cos(a)) * o.hh;
        return separated(x, y, o.x, o.y, otherHW, otherHH);
      }) &&
      MUD.every((m) => separated(x, y, m.x, m.y, m.rx, m.ry)) &&
      fences.every((f) => {
        const a = f.a || 0,
          otherHW = Math.abs(Math.cos(a)) * f.hw + Math.abs(Math.sin(a)) * f.hh,
          otherHH = Math.abs(Math.sin(a)) * f.hw + Math.abs(Math.cos(a)) * f.hh;
        return separated(x, y, f.x, f.y, otherHW, otherHH);
      }) &&
      CPS.every((c) => {
        const dx = Math.max(Math.abs(c.x - x) - halfW, 0);
        const dy = Math.max(Math.abs(c.y - y) - halfH, 0);
        return Math.hypot(dx, dy) > R_CP + 8;
      });

    for (let k = 0; k < 300; k++) {
      const x = minX + Math.random() * (maxX - minX);
      const y = minY + Math.random() * (maxY - minY);
      if (isClear(x, y)) return [x, y];
    }
    for (let y = minY; y <= maxY; y += 24)
      for (let x = minX; x <= maxX; x += 24) if (isClear(x, y)) return [x, y];
    throw new Error('Er is geen vrije plek voor een nieuw terreinelement.');
  }
  function applyMod(m, forceNewCart = false) {
    if (!m) return null;
    const angle = m === 'queue' ? (Math.random() - 0.5) * 0.6 : 0;
    const [x, y] = freeSpot(m, angle);
    const addObstacle = (obstacle) => {
      OBST.push(obstacle);
      return { kind: 'obstacle', value: obstacle };
    };
    if (m === 'mud') {
      const puddle = { x, y, rx: 78, ry: 32 };
      MUD.push(puddle);
      return { kind: 'mud', value: puddle };
    }
    if (m === 'bar')
      return addObstacle({ n: 'Bar 2', x, y, hw: 58, hh: 36, a: 0, col: '#F26B3A' });
    if (m === 'queue')
      return addObstacle({
        n: 'Rij',
        x,
        y,
        hw: 80,
        hh: 15,
        a: angle,
        col: '#C7517A',
      });
    if (m === 'agg')
      return addObstacle({ n: 'Aggregaat', x, y, hw: 46, hh: 30, a: 0, col: '#5F6B7A' });
    if (m === 'dixi')
      return addObstacle({ n: 'Dixi’s', x, y, hw: 40, hh: 32, a: 0, col: '#3EA06B' });
    if (m === 'fence') MAX_FENCES++;
    if (m === 'crowd') {
      const cw = STAGE.w * 0.4;
      return addObstacle({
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
      const c = forceNewCart ? null : OBST.find((o) => o.mover);
      if (c) c.mover.v *= 1.4;
      else
        return addObstacle({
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
    return null;
  }
  function choose(i, late) {
    const isGoalCard = card.goal === true;
    if (isGoalCard && goalObstacleApplied) return;
    const o = card.c.o[i];
    for (const [k, v] of Object.entries(o.fx)) meters[k] = Math.max(0, Math.min(100, meters[k] + v));
    if (isGoalCard) {
      const previousTerrainCount = OBST.length + MUD.length;
      const added = applyMod(o.mod, true);
      if (!added || OBST.length + MUD.length !== previousTerrainCount + 1)
        throw new Error('De doelkeuze moet precies één terreinaanpassing toevoegen.');
      addedTerrain.push(added);
      goalObstacleApplied = true;
    } else applyMod(o.mod);
    if (o.cause) cause = o.cause;
    made.push({ t: card.c.t, l: o.l, late });
    pop(W / 2, 330, (late ? 'Te laat! ' : '') + o.note, late ? '#FF8A7A' : C.sun);
    card = null;
    if (goalReached()) finish();
  }
  function cardHit(x, y) {
    const G = (card && card.geo) || { top: 100, optTop: 160, optH: 102, bottom: 300 };
    if (x < 50 || x > W - 50 || y < G.top || y > G.bottom) return -1;
    if (y >= G.optTop && y <= G.optTop + G.optH) {
      if (x >= 66 && x <= W / 2 - 8) return 0;
      if (x >= W / 2 + 8 && x <= W - 66) return 1;
    }
    return -2;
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
    if (!goalReached()) return;
    banner = { t, s, until: T + dur };
  }

  // ---- People ----
  // No white or grey surfaces on the field: the camera reads white and grey as blocks (fences, golf cart and side walls are coloured).
  const SHIRTS = ['#E0337A', '#19B3A6', '#FFC94A', '#3E8ED0', '#F26B3A', '#8C6BC8', '#7BD389'];
  // Every visitor gets a name and their own feedback.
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
  const goalReached = () => !!stats && stats.arrived >= LV.goal;
  function pop(x, y, t, col) {
    if (!goalReached()) return;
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
      let dx = 0,
        dy = 1;
      /* straight on: every visitor walks and bounces the same way */ if (p.slideT > 0) {
        p.slideT -= dt;
        dx += p.slide[0] * 1.4;
        dy += p.slide[1] * 1.4;
      }
      if (p.auto) {
        const tx = STAGE.x + STAGE.w / 2 - p.x;
        dx += Math.max(-1, Math.min(1, tx / 200)) * 0.8;
      } // attract: they walk to the stage by themselves
      const inMud = MUD.some((m) => ((p.x - m.x) / m.rx) ** 2 + ((p.y - m.y) / m.ry) ** 2 < 1),
        l = Math.hypot(dx, dy) || 1,
        sp = p.sp * (inMud ? 0.4 : 1);
      p.vx += ((dx / l) * sp - p.vx) * Math.min(1, dt * (p.bounceT > 0 ? 0.5 : 2.2));
      p.vy += ((dy / l) * sp - p.vy) * Math.min(1, dt * (p.bounceT > 0 ? 0.5 : 2.2));
      if (p.bounceT > 0) p.bounceT -= dt;
      if (p.hop > 0) p.hop -= dt;
      if (p.mag) {
        // caught by a magnet: sucked in, shrinks, gone (counts as lost)
        const m = p.mag,
          k = Math.min(1, dt * 9);
        p.magT += dt;
        p.x += (m.x - p.x) * k;
        p.y += (m.y - p.y) * k;
        if (p.magT >= MAGNET.suck) {
          p.st = 'gone';
          if (phase === 'day') {
            stats.lost++;
            stats.mag++;
            pop(m.x, m.y - 40, `${p.name} is door een magneet gegrepen`, '#FF8A7A');
          }
        }
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      collide(p);
      for (const m of MAGS) {
        const mx = m.x - p.x,
          my = m.y - p.y,
          d = Math.hypot(mx, my);
        if (d > m.r) continue;
        if (d < MAGNET.core) {
          p.mag = m;
          p.magT = 0;
          break;
        }
        const kk = 1 - d / m.r,
          v = MAGNET.pull * kk * kk * dt;
        p.x += (mx / d) * v;
        p.y += (my / d) * v;
      }
      for (const c of CPS) {
        if (p.taken.has(c.k)) continue;
        if (Math.abs(p.x - c.x) < R_CP + 10 && Math.abs(p.y - c.y) < R_CP + 10) {
          p.taken.add(c.k);
          c.flash = T;
          const n = p.taken.size;
          pop(
            c.x,
            c.y - R_CP - 24,
            n === 3 ? `${p.name} is vol!` : `${p.name}: checkpoint ${c.k + 1}`,
            n === 3 ? C.sun : '#7BD389',
          );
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
        if (!p.auto && phase === 'day') {
          const st = fillOf(p);
          stats.arrived++;
          stats.fill[st]++;
          stats.pts += FILL_PTS[st];
          pop(
            p.stand[0],
            STAGE.y - 14,
            `✓ ${p.name} komt ${FILL_NAMES[st]} aan`,
            st === 2 ? C.sun : '#7BD389',
          );
          if (stats.arrived >= LV.goal) {
            card = createGoalCard();
            return;
          }
        }
      } else if (p.y > H + 20) {
        p.st = 'gone';
        if (!p.auto && phase === 'day') {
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
      go('day');
      return;
    }
    if (phase === 'result' && phaseT > 1.5) {
      go('day', passed() ? (L + 1) % LEVELS.length : L);
      return;
    }
    if (phase !== 'day') return;
    if (card) {
      const ci = cardHit(x, y);
      if (ci >= 0) {
        choose(ci);
        return;
      }
      if (ci === -2) return;
    }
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
  function update(dt) {
    T += dt;
    phaseT += dt;
    if (phase === 'attract' || phase === 'day' || phase === 'dusk')
      moveMovers(phase === 'dusk' ? dt * 0.5 : dt);
    if (
      phase !== 'attract' &&
      T - lastInput > (window.CAM && CAM.wallList().length ? 90 : IDLE_S) &&
      phase !== 'dusk'
    )
      go('attract'); // blocks on the table: wait longer
    if (phase === 'attract') {
      spawnT -= dt;
      if (spawnT <= 0) {
        spawn(true);
        spawnT = 5;
      }
      stepPeople(dt);
    }
    if (phase === 'day') {
      if (!goalReached()) {
        const walking = people.find((p) => !p.auto && p.st === 'walk');
        if (walking) {
          // stuck: hardly moved for STUCK_S seconds -> disappears and comes in again at the entrance (does not count as lost)
          if (!walking.anc || Math.hypot(walking.x - walking.anc[0], walking.y - walking.anc[1]) > 80)
            walking.anc = [walking.x, walking.y, T];
          else if (T - walking.anc[2] > STUCK_S) {
            pop(walking.x, walking.y, `${walking.name} zat vast`, C.sun);
            Object.assign(walking, {
              x: GATE.x,
              y: GATE.y + 20,
              vx: 0,
              vy: 90,
              slideT: 0,
              bounceT: 0,
              hop: 0,
              anc: null,
              born: T,
            });
            pop(GATE.x, GATE.y + 70, `${walking.name} komt opnieuw binnen`, '#7BD389');
          }
        }
        spawnT -= dt;
        if (spawnT <= 0 && phaseT > 1) {
          spawn(false);
          spawnT = NEXT_PAUSE;
        }
        stepPeople(dt);
      } else if (card) {
        card.t += dt;
        if (card.t >= CARD_S) choose(1, true);
      }
    }
    if (phase === 'dusk') {
      stepPeople(dt * 0.5);
      if (phaseT > 2.4 && !outageBannerShown) {
        say('Stroomstoring!', 'Pak de zaklamp en zoek uit wat er misging', 3.2);
        outageBannerShown = true;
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
  const meterAvg = () => Math.round((meters.sfeer + meters.veilig + meters.schoon + meters.crew) / 4);
  function scoreRating(score) {
    const ratio = score / (LV.goal * FILL_PTS[2] + 50);
    if (ratio >= 0.9) return 'Uitstekend';
    if (ratio >= 0.75) return 'Goed';
    if (ratio >= 0.6) return 'Keurig';
    if (ratio >= 0.4) return 'Matig';
    return 'Slecht';
  }
  let lastResult = null;
  try {
    lastResult = JSON.parse(localStorage.getItem('fc_last') || 'null');
  } catch (e) {}
  function finish() {
    pops = [];
    stats.score = stats.pts + Math.round(meterAvg() / 2);
    lastResult = {
      day: LV.name,
      score: stats.score,
      rating: scoreRating(stats.score),
      arrived: stats.arrived,
      goal: LV.goal,
      lost: stats.lost,
      fill: [...stats.fill],
      mag: stats.mag,
      meters: { ...meters },
      made: made.map((m) => ({ ...m })),
    };
    try {
      localStorage.setItem('fc_last', JSON.stringify(lastResult));
    } catch (e) {}
    go('result');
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
    for (const m of MUD) {
      g.fillStyle = '#7A5A3A';
      g.beginPath();
      g.ellipse(m.x, m.y, m.rx, m.ry, 0, 0, 7);
      g.fill();
      g.fillStyle = '#8E6B47';
      g.beginPath();
      g.ellipse(m.x - m.rx * 0.25, m.y - 4, m.rx * 0.45, m.ry * 0.4, 0, 0, 7);
      g.fill();
      text('Modder', m.x, m.y + 2, 15, 'rgba(255,246,226,.85)', 700);
    }
    // gate
    for (const gx of LV.gates) {
      const next = phase === 'day' && gx === nextGate && !people.some((q) => !q.auto && q.st === 'walk');
      rr(gx - 62, 98, 124, 40, 12);
      g.fillStyle = next ? C.stageHi : C.ink;
      g.fill();
      text(next ? 'Volgende' : 'Ingang', gx, 118, 19, C.paper, 800, 'center', 112);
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
      const lit = T - c.flash < 1.2; // checkpoint tile with its number; flashes when a visitor passes
      g.fillStyle = lit ? 'rgba(255,201,60,.45)' : 'rgba(255,107,91,.22)';
      rr(c.x - R_CP - 10, c.y - R_CP - 10, (R_CP + 10) * 2, (R_CP + 10) * 2, 14);
      g.fill();
      g.strokeStyle = lit ? C.sun : '#FF6B5B';
      g.lineWidth = 4;
      g.setLineDash([10, 8]);
      rr(c.x - R_CP - 10, c.y - R_CP - 10, (R_CP + 10) * 2, (R_CP + 10) * 2, 14);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = lit ? C.sun : '#FF6B5B';
      g.beginPath();
      g.arc(c.x, c.y, 22, 0, 7);
      g.fill();
      text(String(c.k + 1), c.x, c.y + 1, 24, lit ? C.ink : '#fff', 800);
    }
    for (const m of MAGS) {
      // range (purple disc, dashed edge) and a red horseshoe; rings that shrink inwards show the pull
      const rg = g.createRadialGradient(m.x, m.y, MAGNET.core, m.x, m.y, m.r);
      rg.addColorStop(0, 'rgba(122,92,250,.3)');
      rg.addColorStop(1, 'rgba(122,92,250,0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(m.x, m.y, m.r, 0, 7);
      g.fill();
      g.strokeStyle = 'rgba(122,92,250,.5)';
      g.lineWidth = 2;
      g.setLineDash([6, 8]);
      g.beginPath();
      g.arc(m.x, m.y, m.r, 0, 7);
      g.stroke();
      g.setLineDash([]);
      for (let i = 0; i < 3; i++) {
        const ph = (T / 1.6 + i / 3) % 1,
          r = m.r - (m.r - MAGNET.core) * ph;
        g.strokeStyle = `rgba(122,92,250,${0.5 * Math.sin(ph * Math.PI)})`;
        g.lineWidth = 3;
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
      g.strokeStyle = '#E8453C';
      g.beginPath();
      g.arc(0, -3, 11, Math.PI, 0);
      g.lineTo(11, 10);
      g.moveTo(-11, -3);
      g.lineTo(-11, 10);
      g.stroke();
      g.fillStyle = '#9AA3AF';
      g.fillRect(-16.5, 6, 11, 7);
      g.fillRect(5.5, 6, 11, 7);
      g.restore();
    }
    if (phase === 'night' || phase === 'result')
      for (const s of SPOTS) {
        g.fillStyle = s.clue ? '#3A2F22' : '#4A4A4A';
        g.beginPath();
        g.arc(s.x, s.y, 7, 0, 7);
        g.fill();
      }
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
    const st = p.auto ? 2 : fillOf(p),
      grey = '#A9B0BC',
      shrink = p.mag ? Math.max(0.2, 1 - p.magT / MAGNET.suck) : 1;
    if (p.mag) {
      g.save();
      g.translate(x, y);
      g.scale(shrink, shrink);
      g.translate(-x, -y);
      g.globalAlpha = shrink;
    }
    if (st === 2 && !p.auto) {
      g.fillStyle = 'rgba(255,201,74,.45)';
      g.beginPath();
      g.arc(x, y - 3 + bob, 15, 0, 7);
      g.fill();
    } // vol: golden glow
    g.fillStyle = st === 0 ? grey : p.col;
    rr(x - 7, y - 6 + bob, 14, 14, 5);
    g.fill();
    if (st === 1) {
      g.fillStyle = grey;
      rr(x - 7, y - 6 + bob, 14, 7, { tl: 5, tr: 5, bl: 0, br: 0 });
      g.fill();
    } // halfvol: coloured up to the waist
    g.strokeStyle = 'rgba(43,30,74,.6)';
    g.lineWidth = 1.5;
    rr(x - 7, y - 6 + bob, 14, 14, 5);
    g.stroke();
    g.fillStyle = st === 0 ? '#C9CED6' : '#F3C9A4';
    g.beginPath();
    g.arc(x, y - 11 + bob, 5.5, 0, 7);
    g.fill();
    if (p.mag) {
      g.restore();
      g.globalAlpha = 1;
    }
    if (big) {
      g.restore();
      const lbl = p.name + ' ' + ['○', '◐', '●'][fillOf(p)];
      g.font = `700 ${14 * UI}px ${FONT}`;
      const tw = g.measureText(lbl).width + 12 * UI,
        th = 20 * UI;
      rr(x - tw / 2, y - 28 - th, tw, th, th / 2);
      g.fillStyle = 'rgba(43,30,74,.82)';
      g.fill();
      text(lbl, x, y - 28 - th / 2, 14, C.paper, 700);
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
      g.fillStyle = 'rgba(255,255,255,.55)';
      for (let x = -f.hw + 14; x < f.hw - 6; x += 26) {
        g.fillRect(x, -f.hh, 10, f.hh * 2);
      }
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
  function drawMeters() {
    rr(16, 62, W - 32, 30, 12);
    g.fillStyle = 'rgba(43,30,74,.78)';
    g.fill();
    METERS.forEach(([k, ic], i) => {
      const x0 = 28 + i * 188,
        v = meters[k] / 100;
      text(ic, x0 + 12, 78, 17, '#fff', 700);
      rr(x0 + 28, 72, 140, 12, 6);
      g.fillStyle = 'rgba(255,255,255,.18)';
      g.fill();
      if (v > 0) {
        rr(x0 + 28, 72, 140 * v, 12, 6);
        g.fillStyle = v < 0.25 ? C.red : v < 0.5 ? C.sun : '#7BD389';
        g.fill();
      }
    });
  }
  function drawCard() {
    if (!card || phase !== 'day') return;
    const c = card.c,
      w = W / 2 - 74;
    const th = 26 * UI * 1.25,
      ols = c.o.map((o) => lines(o.l, w - 24, 20, 800)),
      llh = 20 * UI * 1.2,
      tagLineH = 16 * UI * 1.2,
      tagh = tagLineH * 2;
    const optH =
        12 * UI + Math.max(...ols.map((l) => l.length)) * llh + 6 * UI + tagh + 12 * UI,
      top = H - (14 * UI + th + 8 * UI + optH + 12 * UI + 10 + 14 * UI) - 24,
      optTop = top + 14 * UI + th + 8 * UI,
      barY = optTop + optH + 12 * UI,
      bottom = barY + 10 + 14 * UI;
    card.geo = { top, optTop, optH, bottom };
    g.fillStyle = 'rgba(0,0,0,.25)';
    rr(54, top + 6, W - 100, bottom - top, 20);
    g.fill();
    rr(50, top, W - 100, bottom - top, 20);
    g.fillStyle = '#2B1E4A';
    g.fill(); // dark: the camera must not see the card as a white block
    text('📣 ' + c.t, W / 2, top + 14 * UI + th / 2, 26, C.sun, 800, 'center', W - 140);
    c.o.forEach((o, i) => {
      const x = i ? W / 2 + 8 : 66;
      rr(x, optTop, w, optH, 14);
      g.fillStyle = i ? '#6B4FB0' : C.stageHi;
      g.fill();
      ols[i].forEach((l, j) =>
        text(l, x + w / 2, optTop + 12 * UI + llh * (j + 0.5), 20, '#fff', 800, 'center', w - 16),
      );
      const meterTags = Object.entries(o.fx).map(([k, v]) => {
        const meter = METERS.find((m) => m[0] === k);
        return `${meter[1]} ${meter[2]} ${v > 0 ? '+' : ''}${v}`;
      });
      const tags = [
        meterTags.join(' · '),
        o.mod ? `🗺️ Terrein: ${MOD_LABELS[o.mod] || 'Aanpassing'}` : '',
      ].filter(Boolean);
      tags.forEach((tag, j) =>
        text(
          tag,
          x + w / 2,
          optTop + optH - 12 * UI - tagh + tagLineH * (j + 0.5),
          14,
          '#fff',
          700,
          'center',
          w - 16,
        ),
      );
    });
    const left = 1 - card.t / CARD_S;
    rr(66, barY, W - 132, 10, 5);
    g.fillStyle = 'rgba(255,255,255,.2)';
    g.fill();
    rr(66, barY, (W - 132) * left, 10, 5);
    g.fillStyle = left < 0.3 ? C.red : C.teal;
    g.fill();
  }
  function drawHud() {
    rr(16, 14, W - 32, 44, 14);
    g.fillStyle = 'rgba(43,30,74,.86)';
    g.fill();
    drawMeters();
    if (phase === 'day' || phase === 'dusk') {
      text(
        phase === 'day'
          ? UI > 1.2
            ? `☀ ${LV.name} ${stats.arrived}/${LV.goal}`
            : `☀ ${LV.name}  podium ${stats.arrived}/${LV.goal}`
          : `☀ ${LV.name} voorbij`,
        36,
        37,
        20,
        C.paper,
        800,
        'left',
      );
      text(
        `Podium ${stats.arrived}/${LV.goal}`,
        W / 2 + 30,
        37,
        20,
        stats.arrived >= LV.goal ? '#7BD389' : C.sun,
        800,
        'center',
        200,
      );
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
          ? 'Leg blokken neer: dat zijn je hekken'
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
      g.fillStyle = on ? 'rgba(255,231,168,.95)' : 'rgba(255,246,226,.9)';
      g.fill();
      wrap(CHOICES[i].t, W / 2, y - (CHOICES[i].t.length > 34 ? 12 : 0), W - 260, 24, C.ink, 700);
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
    const y = H - 90;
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
    drawLights(true);
    const y = 470 + Math.sin(T * 1.6) * 6,
      k = UI,
      bw = Math.min(W - 120, 340 * k),
      cta = TOUCH ? 'Tik om te starten' : 'Tik of leg een blok om te starten';
    rr(60, y - 120 * k, W - 120, (230 + 10) * k, 28);
    g.fillStyle = 'rgba(43,30,74,.9)';
    g.fill();
    text('Festivalcrew', W / 2, y - 62 * k, (72 / k) * 1.05, C.sun, 800);
    text('Runt jij vandaag het festival?', W / 2, y + 2 * k, 26, C.paper, 600);
    rr(W / 2 - bw / 2, y + 36 * k, bw, 50 * k, 25 * k);
    g.fillStyle = C.stageHi;
    g.fill();
    text(cta, W / 2, y + 61 * k, 22, '#fff', 800);
  }
  const passed = () => stats.arrived >= LV.goal;
  const nextLabel = () =>
    passed()
      ? L < LEVELS.length - 1
        ? `Door naar ${LEVELS[L + 1].name}`
        : 'Opnieuw vanaf vrijdag'
      : `${LV.name} opnieuw`;
  function drawResult() {
    g.fillStyle = 'rgba(18,14,31,.55)';
    g.fillRect(0, 0, W, H);
    const x = 70,
      y = 240,
      w = W - 140;
    rr(x, y, w, 630, 26);
    g.fillStyle = C.paper;
    g.fill();
    text(`${LV.name} voorbij`, W / 2, y + 60, 46, C.ink, 800, 'center', w - 60);
    text(`${stats.score} punten`, W / 2, y + 120, 34, C.stageHi, 800);
    text(`Beoordeling: ${scoreRating(stats.score)}`, W / 2, y + 158, 22, C.ink, 700);
    const rows = [
      [`Bezoekers op het podium`, `${stats.arrived} van ${LV.goal}`],
      [`Vol · halfvol · leeg`, `${stats.fill[2]} · ${stats.fill[1]} · ${stats.fill[0]}`],
      [`Verdwaald`, `${stats.lost}`],
      [`Festivalmeters`, `${meterAvg()}%`],
    ];
    rows.forEach(([a, b], i) => {
      const yy = y + 190 + i * 50;
      text(a, x + 50, yy, 24, C.ink, 600, 'left', (w - 100) * 0.66);
      text(b, x + w - 50, yy, 24, C.ink, 800, 'right', (w - 100) * 0.3);
      g.fillStyle = 'rgba(43,30,74,.12)';
      g.fillRect(x + 50, yy + 28, w - 100, 2);
    });
    text('Jouw keuzes', W / 2, y + 392, 22, C.ink, 800);
    made
      .slice(0, 4)
      .forEach((m, i) =>
        text(
          `${m.t}: ${m.late ? 'te laat' : m.l.toLowerCase()}`,
          W / 2,
          y + 426 + i * 28 * Math.min(UI, 1.25),
          18,
          m.late ? C.red : C.ink,
          500,
          'center',
          w - 60,
        ),
      );
    if (phaseT > 1.5) {
      rr(W / 2 - 150, y + 556, 300, 48, 24);
      g.fillStyle = C.teal;
      g.fill();
      text(nextLabel(), W / 2, y + 580, 22, '#fff', 800, 'center', 280);
    }
  }

  function frame() {
    g.clearRect(0, 0, W, H);
    drawTerrain();
    if (phase !== 'attract') drawLights(phase === 'day' || phase === 'result');
    for (const p of people) drawPerson(p);
    drawFences();
    let calibrating = false;
    if (window.CAM) {
      const cl = camLayer.getContext('2d');
      cl.clearRect(0, 0, W, H);
      CAM.draw(cl, performance.now());
      calibrating = CAM.state().calibrating;
      if (!calibrating) g.drawImage(camLayer, 0, 0);
    }
    if (phase === 'dusk' || phase === 'night') {
      g.fillStyle = `rgba(255,120,40,${phase === 'dusk' ? Math.min(0.25, phaseT / 8) : 0})`;
      g.fillRect(0, 0, W, H);
      drawDark();
      drawSpotsLit();
      drawChoices();
    }
    if (phase === 'attract') drawAttract();
    if (phase !== 'attract' && phase !== 'result') drawHud();
    drawCard();
    if (phase === 'result') drawResult();
    for (const q of goalReached() ? pops : []) {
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
  let last = performance.now();
  // ---- Tabs: Spelen / Uitleg / Resultaat (the game pauses while a panel is open) ----
  const panel = document.getElementById('panel');
  let tab = 'spelen';
  const esc = (t) =>
    String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function uitlegHTML() {
    return `<h2>Zo werkt het</h2>
  <ol><li>Bezoekers komen om de 2 seconden binnen bij de ingang. Leid ze naar het <b>hoofdpodium</b>.</li>
  <li>Leid ze onderweg langs de drie <b>checkpoints</b>. Elk checkpoint vult een bezoeker verder: leeg (grijs) → halfvol → vol (goud). Een volle bezoeker op het podium levert 20 punten op, een halfvolle 5 en een lege 1.</li>
  <li>Pas op voor <b>magneten</b> 🧲: ze trekken bezoekers naar zich toe. Komt iemand te dichtbij, dan wordt hij gegrepen en telt hij als verdwaald.</li>
  <li>${TOUCH_FENCES ? 'Tik op het veld voor een <b>hek</b>' : 'Leg <b>blokken</b> (wit papier of de grijze staaf) neer als hekken'}: bezoekers botsen ertegen en ketsen af. Wie 10 seconden vastzit, komt opnieuw binnen.</li>
  <li>Zodra het podiumdoel is gehaald, verschijnt onderaan een <b>keuzemelding</b>. Kies binnen 9 seconden; je keuze voegt één obstakel toe, zoals een bar, rij, modderplas of golfkar.</li>
  <li>Als het podiumdoel is gehaald, verschijnt onderaan <b>Doel bereikt!</b> en wordt de uitslag getoond.</li>
  <li>Bezoekers blijven komen tot het doel is gehaald: vrijdag en zaterdag 4, zondag 6, maandag 7 en dinsdag 8 bezoekers op het podium.</li></ol>
  <h3>Bediening</h3>
  ${TOUCH_FENCES ? `<ul><li><b>Hekken:</b> tik op het veld voor een hek, sleep om te verplaatsen, ⟳ om te draaien en ✕ om het hek weg te halen. Je hebt er per dag maar een paar.</li>
  <li><b>Meldingen:</b> tik op je keuze voordat de tijdbalk leeg is.</li></ul>` : `<ul><li><b>Blokken:</b> leg wit papier of de grijze staaf op het scherm, dat zijn je hekken. Verschuif of draai ze met de hand; haal ze weg om een hek weg te halen.</li>
  <li><b>Tikken:</b> alleen om bij een melding te kiezen en om het spel te starten.</li></ul>`}
  <h3>De vier meters</h3>
  <p>Onder de bovenbalk staan vier balken. Ze beginnen elke dag halfvol (50%). Probeer ze zo vol mogelijk te houden: hoe voller, hoe meer punten je aan het eind van de dag krijgt.</p>
  <ul><li><b>🎉 Sfeer:</b> hebben de bezoekers het naar hun zin? Stijgt door extra service, zoals een extra bar of extra lampen bij de lichtshow. Daalt als je een rij laat staan, een foodtruck sluit of iets kapot laat.</li>
  <li><b>🦺 Veiligheid:</b> is het festival veilig? Stijgt als je beveiliging inzet bij drukte voor het podium. Daalt als je de drukte laat gaan.</li>
  <li><b>🧹 Netheid:</b> is het terrein schoon? Stijgt door rijplaten bij regen of extra dixi’s. Daalt als je een regenbui negeert of toiletten op slot zet.</li>
  <li><b>⚡ Crew:</b> hoeveel energie heeft je crew nog? Bijna elke oplossing kost crew, zoals extra beveiliging of een extra bar. Een golfkar voor de bevoorrading spaart je crew juist; alles laten sjouwen put ze uit.</li></ul>
  <p>Bij elke keuze zie je per meter het icoon, de naam en de verandering, bijvoorbeeld 🎉 Sfeer +6. De tweede regel benoemt de terreinaanpassing, zoals 🗺️ Terrein: Modderplas. De kleur van een balk laat zien hoe het ervoor staat: groen is goed, geel is matig en rood (onder 25%) betekent dat je moet ingrijpen.</p>
  <p>Het witte dageindverslag beoordeelt je score als uitstekend, goed, keurig, matig of slecht.</p>
  <p>Het lastige is dat je niet alles tegelijk vol houdt. Een keuze die de sfeer verhoogt, kost vaak crew, en wie niets doet, spaart de crew maar laat een andere balk zakken. Kies dus per melding wat op dat moment het belangrijkst is.</p>
  <button class="go" data-go="spelen">Spelen</button>`;
  }
  function resultHTML() {
    const r = lastResult;
    if (!r)
      return `<h2>Nog geen resultaat</h2><p>Speel eerst een festivaldag; daarna zie je hier hoe het ging.</p><button class="go" data-go="spelen">Spelen</button>`;
    const bar = (k, ic, n) =>
      `<div class="row"><span>${ic} ${n}</span><b>${r.meters[k]}%</b></div><div class="bar"><i style="width:${r.meters[k]}%"></i></div>`;
    return `<h2>${esc(r.day)}</h2><div class="big">${r.score} punten</div>
  <div class="row"><span>Beoordeling</span><b>${esc(r.rating || '—')}</b></div>
  <div class="row"><span>Bezoekers op het podium</span><b>${r.arrived} van ${r.goal}</b></div>
  ${r.fill ? `<div class="row"><span>Vol · halfvol · leeg</span><b>${r.fill[2]} · ${r.fill[1]} · ${r.fill[0]}</b></div>` : ''}
  <div class="row"><span>Verdwaald</span><b>${r.lost}${r.mag ? ` (${r.mag} door een magneet)` : ''}</b></div>
  <h3>Festivalmeters</h3>${bar('sfeer', '🎉', 'Sfeer')}${bar('veilig', '🦺', 'Veiligheid')}${bar('schoon', '🧹', 'Netheid')}${bar('crew', '⚡', 'Crew')}
  <h3>Jouw keuzes</h3>${r.made.length ? '<ul>' + r.made.map((m) => `<li>${esc(m.t)}: ${m.late ? 'te laat' : esc(m.l.toLowerCase())}</li>`).join('') + '</ul>' : '<p>Geen meldingen gehad.</p>'}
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
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (tab === 'spelen') update(dt);
    frame();
    requestAnimationFrame(loop);
  }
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
  go('attract');
  requestAnimationFrame(loop);
  window.__fc = {
    crew: () => ({
      meters,
      cause,
      made,
      card: card && card.c.t,
      obst: OBST.map((o) => o.n),
      mud: MUD.length,
      fences: MAX_FENCES,
      choices: CHOICES.map((c) => c.t),
      spots: SPOTS.map((s) => s.t),
    }),
    choose: (i) => choose(i),
    step: (dt) => update(dt),
    sim: (li, fs, secs = 240) => {
      go('day', li);
      for (const [x, y, a] of fs) fences.push({ x, y, a, hw: 70, hh: 12, born: 0 });
      for (let k = 0; k < secs * 60; k++) {
        lastInput = T;
        update(1 / 60);
        if (phase !== 'day') break;
      }
      const r = { ...stats };
      go('attract');
      return r;
    },
    pp: () => people.map((p) => [Math.round(p.x), Math.round(p.y), p.st]),
    poke: () => {
      lastInput = T;
    },
    state: () => ({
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
