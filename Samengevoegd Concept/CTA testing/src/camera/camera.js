/*
 * Festivalcrew – samengevoegd concept
 * Koppeling met camera_bridge.py (websocket, standaard ws://127.0.0.1:8765, aan te passen met ?bridge=):
 * herkent papieren blokken en regelt de kalibratie (toets K).
 * Overgenomen uit People Manager; de paar namen die de module van zijn oude game nodig heeft, staan bovenaan.
 * Moet vóór src/game/festival.js geladen worden.
 */
// ===== Shared with People Manager: the camera link (camera_bridge.py), copied unchanged below. =====
// It only needs these few names from its old game; the chip/plank parts of People Manager are not used here.
const W = 792,
  H = 1152,
  cv = document.getElementById('c'),
  $ = (id) => document.getElementById(id);
const DARK = false,
  BOUNCE = { on: true },
  PLANK_L = 200,
  PLANK_W = 24,
  Z = { water: [] },
  blocks = [];
const bid = () => 0,
  blockAt = () => null,
  rad = (d) => (d * Math.PI) / 180,
  inRect = () => false,
  rectCollide = () => null,
  bounceRect = () => {};
function tone() {} // no sounds in this prototype
function touch() {
  window.dispatchEvent(new Event('fc-touch'));
} // a block was placed/moved: counts as playing
function toast(html) {
  window.dispatchEvent(new CustomEvent('fc-toast', { detail: html }));
}
function sysToast(html) {
  toast(html);
}
window.CAM = (() => {
  // camera_bridge.py address; override with ?bridge=ws://host:port (e.g. when the bridge runs on another pc)
  const URL_ = new URLSearchParams(location.search).get('bridge') || 'ws://127.0.0.1:8765',
    RETRY_MIN = 1000,
    RETRY_MAX = 8000,
    STALE = 1500,
    LOST_GRACE = 250,
    FADE_MS = 1200;
  // Calibration targets are inset so the whole object fits on the canvas; the transform extrapolates to the edges.
  const CAL_KEY = 'pm-camera-calibration-v1',
    CAL_INSET = 0.15,
    CAL_HOLD = 900,
    CAL_STILL = 0.012,
    CAL_MOVE = 0.05,
    OFF_CANVAS = 60;
  // Cursor ring radius in screen pixels. It must lie just outside the physical object, otherwise the object
  // hides it. The default fits an AirPods case on a ~24" monitor; override with index.html?camring=180.
  const RING_PX = Math.min(400, Math.max(30, +(location.search.match(/[?&]camring=(\d+)/) || [])[1] || 150));
  let ws = null,
    retryT = null,
    retryMs = RETRY_MIN,
    connected = false,
    lastMsg = 0,
    lastSeen = 0,
    objs = [],
    cur = null,
    lastDraw = 0,
    failed = false,
    warned = false,
    raw = null;
  let cal = null,
    calib = null,
    ringR = 100;

  // ---- Physical chips (fiches) ----
  // The bridge reports each chip with kind, position, rim point (size) and, for the red chip, the yellow
  // segment as heading point. Each chip becomes a real block in the existing simulation:
  //   redirect (red)  -> 'arrow' block: people walk on in the direction of the yellow segment
  //   split    (green)-> 'split' block: people turn into one of two branches, relative to their own walking
  //                       direction (same rule as the wooden roll). Edit turns/ratio below to change it.
  // Colors of the camera visuals: saturated blue (never white/red/yellow/green: those are detection colors).
  const VIS = DARK
    ? { line: '#3D8BFF', shade: 'rgba(5,10,20,.6)', held: '#6B7686' }
    : { line: '#2F7FD1', shade: 'rgba(34,52,79,.45)', held: '#9AA3AF' };
  const CHIPS = {}; // fiches uitgeschakeld
  const CHIP_GRACE = 2000,
    CHIP_PAD = 6,
    CHIP_POS_DB = 4,
    CHIP_ANG_DB = 4; // ms kept after loss; trigger margin; dead bands (canvas px / degrees)
  // A white block that lies still is frozen in the game: camera noise must not shake it or make it blink.
  const WALL_SETTLE_MS = 600, // after this long without real movement the wall is "settled"
    WALL_MOVE_FRAC = 0.6, // settled: only moves when shifted more than 60% of its half short side (a real move)
    WALL_SIZE_FRAC = 0.3, // ... or its size changes more than 30%
    WALL_TURN_DB = 12, // ... or it turns more than 12 degrees
    WALL_AVG_MS = 250, // incoming positions are averaged over about this long before they are compared
    WALL_OVERLAP_IN = 0.2, // blocks may touch: overlap is only counted beyond 20% of the short side into each other
    WALL_KEEP_MS = 1200; // a block that drops out of the camera image stays this long (a hand over it, a blink)
  const chips = new Map(); // bridge id -> {kind, b (block in the simulation), seen, held, wet}
  // ---- White blocks: walls ----
  // A wall does not choose a direction. A person who walks into it is stopped and walks along its edge;
  // past the corner the person continues in the direction they had before (from the entrance: downwards).
  const WALL = { pad: 6, name: 'blok' }; // pad: half the width of a person (canvas units)
  const walls = new Map(); // bridge id -> {x, y, hw, hh, ar (radians), cs, sn, seen, held}
  let wallsVer = 0; // goes up whenever a wall appears, moves or disappears (the flow field is rebuilt then)
  const angDiff = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
  // [ ] exposure, , . fine brightness, A auto exposure, B reference image: also usable from the game window
  const BRIDGE_KEYS = ['[', ']', '-', '=', '+', ',', '.', 'a', 'A', 'b', 'B'];
  let expoAsked = 0,
    expoShown = '';
  let debug = /[?&]camdebug\b/.test(location.search); // open index.html?camdebug to show raw coordinates on the canvas
  const listeners = new Set(),
    el = $('camStatus');
  const LABEL = {
    off: 'Camera niet verbonden',
    on: 'Camera verbonden',
    seen: 'Camera verbonden · object in beeld',
    cal: 'Camera kalibreren…',
  };
  const LABEL_UNCAL = {
    on: 'Camera verbonden · niet gekalibreerd (K)',
    seen: 'Object in beeld · niet gekalibreerd (K)',
  };
  function status(s) {
    let txt = (!cal && LABEL_UNCAL[s]) || LABEL[s];
    if (s === 'cal' && calib && calib.auto)
      txt =
        calib.phase === 'edges'
          ? 'Camera kalibreren: lenscorrectie · Esc = stoppen'
          : `Camera kalibreren ${Math.min(calib.i + 1, ACAL_GRID.length)}/${ACAL_GRID.length} · Esc = stoppen`;
    if (s === 'seen' && (chips.size || walls.size))
      txt =
        [
          ...new Set(
            [...chips.values()]
              .map((c) => CHIPS[c.kind].name)
              .concat(walls.size ? [walls.size > 1 ? 'blokken' : 'blok'] : []),
          ),
        ].join(' + ') +
        ' in beeld' +
        (cal ? '' : ' · niet gekalibreerd (K)');
    if (el && (el.dataset.s !== s || el.lastChild.textContent !== txt)) {
      el.dataset.s = s;
      el.lastChild.textContent = txt;
    }
  }
  const num = (v) => typeof v === 'number' && Number.isFinite(v),
    c01 = (v) => Math.min(1, Math.max(0, v));
  // Only accept normalized values (0..1). Do not silently clamp values outside that range (e.g. pixels):
  // that would leave the cursor stuck in a corner and hide the real error.
  const inRange = (nx, ny) => {
    const ok = num(nx) && num(ny) && nx >= -0.02 && nx <= 1.02 && ny >= -0.02 && ny <= 1.02;
    if (!ok && num(nx) && num(ny) && !warned) {
      warned = true;
      console.warn(
        '[camera] coördinaten buiten 0..1 genegeerd (pixels in plaats van genormaliseerd?):',
        nx,
        ny,
      );
    }
    return ok;
  };

  // ---- Perspective transform (4 point pairs, h33 = 1) ----
  function solveH(src, dst) {
    const A = [],
      b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i],
        [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      b.push(v);
    }
    for (let c = 0; c < 8; c++) {
      // Gauss-Jordan with partial pivoting
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      [A[c], A[p]] = [A[p], A[c]];
      [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++)
        if (r !== c && A[r][c]) {
          const f = A[r][c] / A[c][c];
          for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
          b[r] -= f * b[c];
        }
    }
    return [...b.map((v, i) => v / A[i][i]), 1];
  }
  const hw = (h, x, y) => h[6] * x + h[7] * y + h[8];
  function applyH(c, x, y) {
    const w = hw(c.h, x, y);
    if (!(w * c.sign > 1e-9)) return null; // behind the transform's horizon
    return [(c.h[0] * x + c.h[1] * y + c.h[2]) / w, (c.h[3] * x + c.h[4] * y + c.h[5]) / w];
  }
  const targets = () => [
    [CAL_INSET * W, CAL_INSET * H],
    [(1 - CAL_INSET) * W, CAL_INSET * H],
    [(1 - CAL_INSET) * W, (1 - CAL_INSET) * H],
    [CAL_INSET * W, (1 - CAL_INSET) * H],
  ];
  function makeCal(pts) {
    // null if the four camera points do not form a usable (convex, large enough) quad
    const cross = [0, 1, 2, 3].map((i) => {
      const [a, b, c] = [pts[i], pts[(i + 1) % 4], pts[(i + 2) % 4]];
      return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    });
    if (!(cross.every((v) => v > 0) || cross.every((v) => v < 0))) return null;
    const area =
      Math.abs(
        pts.reduce((s, p, i) => {
          const q = pts[(i + 1) % 4];
          return s + p[0] * q[1] - q[0] * p[1];
        }, 0),
      ) / 2;
    if (area < 0.002) return null;
    const h = solveH(pts, targets());
    if (!h || !h.every(Number.isFinite)) return null;
    const sign = Math.sign(hw(h, pts[0][0], pts[0][1]));
    if (!sign || !pts.every(([x, y]) => hw(h, x, y) * sign > 0)) return null;
    return { h, sign, pts };
  }
  // ---- Multi-point calibration (automatic, K): least-squares perspective + correction for lens curvature ----
  function solveLin(A, b) {
    const n = b.length,
      M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++)
        if (r !== c) {
          const f = M[r][c] / M[c][c];
          for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
        }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  function lsq(rows, rhs, ridge = 0) {
    const n = rows[0].length,
      A = Array.from({ length: n }, () => Array(n).fill(0)),
      b = Array(n).fill(0);
    rows.forEach((r, k) => {
      for (let i = 0; i < n; i++) {
        b[i] += r[i] * rhs[k];
        for (let j = 0; j < n; j++) A[i][j] += r[i] * r[j];
      }
    });
    for (let i = 0; i < n; i++) A[i][i] += ridge;
    return solveLin(A, b);
  }
  // Lens curvature (barrel distortion of a wide-angle webcam): camera points are first "straightened" around
  // the image center (radial model, k1/k2), then the perspective transform is applied. k1/k2 are found from the
  // calibration points themselves.
  function undist(c, x, y) {
    if (!c.k) return [x, y];
    const A = c.aspect || 16 / 9,
      u = (x - 0.5) * A,
      v = y - 0.5,
      r2 = u * u + v * v,
      f = 1 + c.k[0] * r2 + c.k[1] * r2 * r2;
    return [0.5 + (u * f) / A, 0.5 + v * f];
  }
  function applyCal(c, x, y) {
    const p = undist(c, x, y),
      q = applyH(c, p[0], p[1]);
    if (!q || !c.res) return q;
    // residual correction: what the lens model + perspective still get wrong at the measured grid points,
    // interpolated (inverse distance) to every other point. Covers distortion the radial model cannot describe.
    let sx = 0,
      sy = 0,
      sw = 0;
    for (const [px, py, ex, ey] of c.res) {
      const w = 1 / ((q[0] - px) ** 2 + (q[1] - py) ** 2 + 400);
      sx += w * ex;
      sy += w * ey;
      sw += w;
    }
    return [q[0] + sx / sw, q[1] + sy / sw];
  }
  function fitH(cam, canv) {
    // least-squares perspective transform (more than 4 points)
    const rows = [],
      rhs = [];
    cam.forEach(([x, y], k) => {
      const X = canv[k][0] / W,
        Y = canv[k][1] / H;
      rows.push([x, y, 1, 0, 0, 0, -X * x, -X * y]);
      rhs.push(X);
      rows.push([0, 0, 0, x, y, 1, -Y * x, -Y * y]);
      rhs.push(Y);
    });
    const g = lsq(rows, rhs);
    if (!g || !g.every(Number.isFinite)) return null;
    const h = [g[0] * W, g[1] * W, g[2] * W, g[3] * H, g[4] * H, g[5] * H, g[6], g[7], 1];
    const sign = Math.sign(hw(h, cam[0][0], cam[0][1]));
    if (!sign || !cam.every(([x, y]) => hw(h, x, y) * sign > 0)) return null;
    return { h, sign };
  }
  // With only the 4 corners the perspective fits them exactly, so the corners alone cannot reveal lens curvature.
  // The outline of the lit field can: on the screen its sides are straight lines (x=0, x=W, y=0, y=H). The lens
  // (k1/k2) is chosen so the mapped outline is as straight as possible (spread per side; a uniform glow that
  // shifts a whole side does not matter). Points near the rounded canvas corners are left out.
  function edgeSides(base, edges) {
    const out = [];
    for (const p of edges) {
      const q = applyCal(base, p[0], p[1]);
      if (!q) continue;
      const d = [Math.abs(q[0]), Math.abs(W - q[0]), Math.abs(q[1]), Math.abs(H - q[1])],
        side = d.indexOf(Math.min(...d));
      const along = side < 2 ? q[1] / H : q[0] / W;
      if (d[side] > 0.06 * Math.min(W, H) || along < 0.08 || along > 0.92) continue;
      out.push([p, side]);
    }
    return out;
  }
  function edgeRms(c, sides) {
    const v = [[], [], [], []];
    for (const [p, side] of sides) {
      const q = applyCal(c, p[0], p[1]);
      if (!q) return 1e9;
      v[side].push(side < 2 ? q[0] : q[1]);
    }
    let s = 0,
      n = 0;
    for (const a of v) {
      if (a.length < 5) continue;
      const m = a.reduce((x, y) => x + y, 0) / a.length;
      for (const x of a) {
        s += (x - m) ** 2;
        n++;
      }
    }
    return n ? Math.sqrt(s / n) : 1e9;
  }
  function fitCal(cam, canv, aspect, edges) {
    if (!cam || cam.length < 4) return null;
    const A = aspect || 16 / 9;
    const tryK = (k) => {
      const c0 = { k, aspect: A },
        pts = cam.map((p) => undist(c0, p[0], p[1])),
        f = fitH(pts, canv);
      if (!f) return null;
      const c = { ...f, k, aspect: A },
        e = Math.sqrt(
          cam.reduce((s, p, i) => {
            const q = applyCal(c, p[0], p[1]);
            return s + (q ? (q[0] - canv[i][0]) ** 2 + (q[1] - canv[i][1]) ** 2 : 1e6);
          }, 0) / cam.length,
        );
      c.rms = e;
      return c;
    };
    let best = tryK([0, 0]);
    if (!best) return null;
    const noLens = best.rms;
    const sides = cam.length < 8 && Array.isArray(edges) && edges.length >= 20 ? edgeSides(best, edges) : [];
    if (sides.length >= 20) {
      // lens from the straight field edges (corners-only calibration)
      const eK = (k) => {
          const c = tryK(k);
          return c ? edgeRms(c, sides) : 1e9;
        },
        g = (1 + Math.sqrt(5)) / 2,
        e0 = eK([0, 0]);
      const search = (k2) => {
        let a = -1,
          b = 1,
          c = b - (b - a) / g,
          d = a + (b - a) / g,
          fc = eK([c, k2]),
          fd = eK([d, k2]);
        for (let i = 0; i < 40; i++) {
          if (fc < fd) {
            b = d;
            d = c;
            fd = fc;
            c = b - (b - a) / g;
            fc = eK([c, k2]);
          } else {
            a = c;
            c = d;
            fc = fd;
            d = a + (b - a) / g;
            fd = eK([d, k2]);
          }
        }
        const k = [(a + b) / 2, k2];
        return { k, e: eK(k) };
      };
      let bk = { k: [0, 0], e: e0 };
      for (let k2 = -0.4; k2 <= 0.401; k2 += 0.1) {
        const r = search(+k2.toFixed(2));
        if (r.e < bk.e) bk = r;
      }
      for (let k2 = bk.k[1] - 0.08; k2 <= bk.k[1] + 0.081; k2 += 0.02) {
        const r = search(+k2.toFixed(3));
        if (r.e < bk.e) bk = r;
      }
      if (bk.e < e0 * 0.7) {
        const c = tryK(bk.k);
        if (c) best = c;
      } // only use the lens model when it clearly straightens the edges
      best.edgeRms = edgeRms(best, sides);
      best.edgeRmsNoLens = e0;
    }
    if (cam.length >= 8) {
      // search the lens curvature (golden-section search on k1 for a few k2 values)
      const g = (1 + Math.sqrt(5)) / 2;
      const search = (k2) => {
        let a = -1,
          b = 1,
          c = b - (b - a) / g,
          d = a + (b - a) / g;
        const f = (k1) => {
          const r = tryK([k1, k2]);
          return r ? r.rms : 1e9;
        };
        let fc = f(c),
          fd = f(d);
        for (let i = 0; i < 40; i++) {
          if (fc < fd) {
            b = d;
            d = c;
            fd = fc;
            c = b - (b - a) / g;
            fc = f(c);
          } else {
            a = c;
            c = d;
            fc = fd;
            d = a + (b - a) / g;
            fd = f(d);
          }
        }
        return tryK([(a + b) / 2, k2]);
      };
      for (let k2 = -0.4; k2 <= 0.401; k2 += 0.1) {
        const r = search(+k2.toFixed(2));
        if (r && r.rms < best.rms) best = r;
      }
      for (let k2 = best.k[1] - 0.08; k2 <= best.k[1] + 0.081; k2 += 0.02) {
        const r = search(+k2.toFixed(3));
        if (r && r.rms < best.rms) best = r;
      }
      if (!(best.rms < noLens * 0.9)) best = tryK([0, 0]); // only use the lens model when it clearly helps
    }
    if (cam.length >= 8) {
      // enough grid points: store the remaining error per point for applyCal
      best.res = cam
        .map((p, i) => {
          const q = applyCal(best, p[0], p[1]);
          return q ? [q[0], q[1], canv[i][0] - q[0], canv[i][1] - q[1]] : null;
        })
        .filter(Boolean);
      best.rmsModel = best.rms;
      best.rms = 0;
    }
    best.rmsNoLens = noLens;
    best.auto = { cam, canv, aspect: A, ...(Array.isArray(edges) && edges.length ? { edges } : {}) };
    best.lens = !!(best.k[0] || best.k[1]);
    return best;
  }
  function loadCal() {
    try {
      const c = JSON.parse(localStorage.getItem(CAL_KEY) || 'null');
      if (c && c.auto && Array.isArray(c.auto.cam) && Array.isArray(c.auto.canv)) {
        const f = fitCal(c.auto.cam, c.auto.canv, c.auto.aspect, c.auto.edges);
        if (f && okRect(c.rect)) f.rect = c.rect;
        return f;
      }
      const m =
        c &&
        Array.isArray(c.pts) &&
        c.pts.length === 4 &&
        c.pts.every((p) => Array.isArray(p) && p.length === 2 && p.every(num))
          ? makeCal(c.pts)
          : null;
      if (m && okRect(c.rect)) m.rect = c.rect;
      return m;
    } catch (e) {
      return null;
    }
  }
  function saveCal() {
    try {
      if (!cal) localStorage.removeItem(CAL_KEY);
      else
        localStorage.setItem(
          CAL_KEY,
          JSON.stringify(
            cal.auto
              ? { auto: cal.auto, rms: cal.rms, rect: cal.rect, at: new Date().toISOString() }
              : { pts: cal.pts, rect: cal.rect, at: new Date().toISOString() },
          ),
        );
    } catch (e) {}
  }

  // The calibration links camera points to the canvas *as it lay on the screen during calibration*. If the page
  // layout changes afterwards (header wraps to two lines, window resized, zoom, other monitor scaling), the canvas
  // moves or scales on the screen and every block would land off by that shift. So the canvas position on the
  // screen at calibration time is stored (rect) and every mapped point is converted to the canvas as it lies now.
  const viewRect = () => {
    const r = cv.getBoundingClientRect();
    return { l: r.left, t: r.top, w: r.width, h: r.height };
  };
  const okRect = (r) => !!r && [r.l, r.t, r.w, r.h].every(num) && r.w > 0 && r.h > 0;
  function relayout(p) {
    if (!p || !cal || !okRect(cal.rect)) return p;
    const a = cal.rect,
      b = viewRect();
    if (!(b.w > 0 && b.h > 0)) return p;
    return [((a.l + (p[0] / W) * a.w - b.l) / b.w) * W, ((a.t + (p[1] / H) * a.h - b.t) / b.h) * H];
  }
  function rectShift() {
    if (!cal || !okRect(cal.rect)) return null;
    const a = cal.rect,
      b = viewRect();
    return Math.max(Math.abs(a.l - b.l), Math.abs(a.t - b.t), Math.abs(a.w - b.w), Math.abs(a.h - b.h));
  }
  // ---- Fine-tuning on top of the calibration (left over offset or size difference) ----
  // Arrow keys: shift everything 1 unit (Shift: 5). N / M: make blocks 1% smaller / larger. 0: reset.
  // Stored per browser; a new calibration (K) starts again from zero.
  let fine = { dx: 0, dy: 0, s: 1 };
  try {
    fine = Object.assign(fine, JSON.parse(localStorage.getItem('fc_fine') || '{}'));
  } catch (e) {}
  function fineTune(p) {
    if (!p) return p;
    return [(p[0] - W / 2) * fine.s + W / 2 + fine.dx, (p[1] - H / 2) * fine.s + H / 2 + fine.dy];
  }
  function setFine(f, msg) {
    fine = f;
    try {
      localStorage.setItem('fc_fine', JSON.stringify(fine));
    } catch (e) {}
    if (typeof sysToast === 'function')
      sysToast(
        `<i>🎯</i><div>Fijnafstelling<small>${msg} · verschuiving ${fine.dx}, ${fine.dy} · grootte ${Math.round(fine.s * 100)}%</small></div>`,
      );
  }
  function toCanvas(nx, ny) {
    if (!cal) return [c01(nx) * W, c01(ny) * H]; // uncalibrated: whole camera frame = canvas
    const p = fineTune(relayout(applyCal(cal, nx, ny)));
    if (!p || p[0] < -OFF_CANVAS || p[0] > W + OFF_CANVAS || p[1] < -OFF_CANVAS || p[1] > H + OFF_CANVAS)
      return null; // object lies next to the playfield
    return [Math.min(W, Math.max(0, p[0])), Math.min(H, Math.max(0, p[1]))];
  }

  function mapRaw(nx, ny) {
    return cal ? fineTune(relayout(applyCal(cal, nx, ny))) : [nx * W, ny * H];
  } // helper points (rim, heading): no clamping

  // ---- Calibration: hold the object still on each target; the averaged raw position is recorded ----
  function startCal() {
    calib = { pts: [], buf: [], seen: false, near: false };
    cur = null;
    console.info('[camera] kalibratie gestart');
  }
  function stopCal() {
    if (calib && calib.auto) sendCal({ cmd: 'cancel' });
    calib = null;
  }
  // Automatic: the field turns black, one bright square at a time is shown at a known spot, the bridge
  // reports where the camera sees it. Only the four corners of the field (clockwise from top left); no object
  // has to be placed. Four points give an exact perspective transform; the lens curvature follows from the outline
  // of the lit field afterwards (see edgeSides).
  const ACAL_GRID = [
    [0.06, 0.08],
    [0.94, 0.08],
    [0.94, 0.92],
    [0.06, 0.92],
  ]; // only the four corners of the field
  const ACAL_SIZE = 44,
    ACAL_SHOW = 150,
    ACAL_TIMEOUT = 7000;
  const acalTarget = (i) => [ACAL_GRID[i][0] * W, ACAL_GRID[i][1] * H];
  function sendCal(o) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'cal', ...o }));
  }
  function startAutoCal() {
    fine = { dx: 0, dy: 0, s: 1 }; // a new calibration starts without fine-tuning
    try {
      localStorage.removeItem('fc_fine');
    } catch (e) {}
    if (!ws || ws.readyState !== 1) {
      if (typeof toast === 'function') sysToast('<i>📷</i>Camera niet verbonden: handmatige kalibratie');
      startCal();
      return;
    }
    calib = {
      auto: true,
      phase: 'black',
      t: performance.now(),
      sent: false,
      i: 0,
      tries: 0,
      cam: [],
      canv: [],
      missed: [],
      rect: viewRect(),
      moved: 0,
    };
    cur = null;
    console.info('[camera] automatische kalibratie gestart');
  }
  const ACAL_EDGES = 99; // request id for the field outline
  function acalNext(now) {
    const s = calib;
    s.i++;
    s.tries = 0;
    s.t = now;
    s.sent = false;
    if (s.i >= ACAL_GRID.length) {
      if (s.cam.length >= 4) {
        s.phase = 'edges';
        s.i = ACAL_EDGES;
      } else acalFinish();
    }
  } // lit field for the lens correction
  function acalFinish() {
    const s = calib;
    calib = null;
    sendCal({ cmd: 'cancel' });
    console.info(
      '[camera] kalibratiepunten (camera -> scherm)',
      JSON.stringify(s.cam.map((p, k) => [p.map((v) => +v.toFixed(3)), s.canv[k].map(Math.round)])),
    );
    const c = s.cam.length >= 4 ? fitCal(s.cam, s.canv, s.aspect, s.edges) : null; // all four corners are needed
    const off = c && Array.isArray(s.edges) && s.edges.length >= 20 ? outlineOffset(c, s.edges) : null;
    if (c && off && off.px > CAL_MAX_OFF) {
      // the lit field does not land on the field edges: outline or a corner measured wrong
      // Use the four corners anyway (without lens correction): the old calibration is most likely worse. If the
      // outline is now still off, the corner measurement is wrong; kalibratie_rand.png (bridge) shows the outline.
      const c0 = fitCal(s.cam, s.canv, s.aspect);
      if (c0) {
        c0.rect = s.rect;
        cal = c0;
        saveCal();
        setObjs(objs);
      }
      console.warn(
        '[camera] randcontrole mislukt: rand wijkt',
        off.px.toFixed(0),
        'px af, vooral aan de',
        off.side,
        '| per kant (links, rechts, boven, onder):',
        off.perSide,
        'px, punten:',
        off.n,
        '| gekalibreerd op 4 hoeken zonder lenscorrectie',
      );
      if (typeof toast === 'function')
        sysToast(
          `<i>⚠️</i><div>Gekalibreerd op de 4 hoeken, zonder lenscorrectie<small>De randcontrole klopte niet (${off.px.toFixed(0)} px, vooral ${off.side}). Ligt de omtrek van een blok nog verkeerd? Stuur dan kalibratie_rand.png uit de map van camera_bridge.py.</small></div>`,
        );
      return;
    }
    if (c) {
      if (off) c.outlinePx = off.px;
      c.rect = s.rect;
      cal = c;
      saveCal();
      setObjs(objs);
      if (s.moved > 2 && typeof toast === 'function')
        sysToast(
          '<i>⚠️</i><div>Het speelveld verschoof tijdens het kalibreren<small>Laat het venster met rust en druk nog een keer K.</small></div>',
        );
      console.info('[camera] speelveld op het scherm tijdens kalibratie', s.rect);
      console.info(
        '[camera] automatische kalibratie',
        s.cam.length,
        'punten, gemiddelde afwijking',
        c.rms.toFixed(1),
        'px',
        c.lens
          ? `(lenscorrectie k1=${c.k[0].toFixed(3)} k2=${c.k[1].toFixed(3)}; zonder: ${c.rmsNoLens.toFixed(1)} px)`
          : '',
        c.edgeRms != null
          ? `rand recht tot ${c.edgeRms.toFixed(1)} px (zonder lenscorrectie ${c.edgeRmsNoLens.toFixed(1)} px)`
          : '',
        s.missed,
      );
      if (typeof toast === 'function')
        sysToast(
          `<i>🎯</i><div>Camera gekalibreerd<small>${s.cam.length} punten · gemiddelde afwijking ${c.rms.toFixed(1).replace('.', ',')} px${c.lens ? ' · met lenscorrectie' : ''}${c.outlinePx != null ? ` · rand ${c.outlinePx.toFixed(0)} px` : ''}</small></div>`,
        );
    } else if (typeof toast === 'function')
      sysToast(
        `<i>⚠️</i><div>Kalibratie mislukt<small>${s.cam.length} van ${ACAL_GRID.length} punten gezien${s.missed[0] ? ': ' + s.missed[0] : ''}. Staat de game op het volle scherm en ziet de camera het hele speelveld?</small></div>`,
      );
  }
  // Independent check of a calibration: the outline of the lit field must land on the canvas edges.
  // Returns the distance (canvas px) of the worst side and which side that is.
  const CAL_MAX_OFF = 20;
  function outlineOffset(c, edges) {
    const d = [],
      per = [[], [], [], []];
    for (const p of edges) {
      const q = applyCal(c, p[0], p[1]);
      if (!q) {
        d.push(1e4);
        continue;
      }
      const e = [Math.abs(q[0]), Math.abs(W - q[0]), Math.abs(q[1]), Math.abs(H - q[1])],
        k = e.indexOf(Math.min(...e));
      d.push(e[k]);
      per[k].push(e[k]);
    }
    const median = (a) => {
      if (!a.length) return 0;
      const b = [...a].sort((x, y) => x - y);
      return b[Math.floor(b.length / 2)];
    };
    const m = per.map(median),
      worst = m.indexOf(Math.max(...m)); // median per side: a block lying on the edge (notch) does not count
    return {
      px: Math.max(median(d), m[worst]),
      side: ['linkerkant', 'rechterkant', 'bovenkant', 'onderkant'][worst],
      perSide: m.map((v) => Math.round(v)),
      n: per.map((a) => a.length),
    };
  } // worst side counts: one wrong corner bends one or two sides
  function acalTick(now) {
    const s = calib;
    if (!s || !s.auto) return;
    if (!connected) {
      calib = null;
      if (typeof toast === 'function') sysToast('<i>⚠️</i>Kalibratie gestopt: camera niet verbonden');
      return;
    }
    if (!s.sent && now - s.t > (s.phase === 'black' ? 700 : ACAL_SHOW)) {
      s.sent = true;
      s.sentT = now;
      sendCal(
        s.phase === 'black'
          ? { cmd: 'ref' }
          : s.phase === 'edges'
            ? {
                cmd: 'edges',
                i: ACAL_EDGES,
                quad: [0, 1, 2, 3].every((k) => (s.gi || []).includes(k))
                  ? [0, 1, 2, 3].map((k) => s.cam[s.gi.indexOf(k)])
                  : null,
              }
            : { cmd: 'point', i: s.i },
      );
    } // quad: search area for the outline
    if (s.sent && now - s.sentT > ACAL_TIMEOUT) {
      // no answer
      if (s.phase === 'black') {
        calib = null;
        if (typeof toast === 'function')
          sysToast('<i>⚠️</i>Kalibratie: geen antwoord van camera_bridge.py (nieuwe versie nodig?)');
      } else if (s.phase === 'edges')
        acalFinish(); // old camera_bridge.py: calibrate without lens correction
      else {
        s.missed.push('geen antwoord');
        acalNext(now);
      }
    }
  }
  function onCalMsg(m) {
    const s = calib,
      now = performance.now();
    if (!s || !s.auto) return;
    if (m.ref && s.phase === 'black') {
      s.phase = 'point';
      s.i = 0;
      s.t = now;
      s.sent = false;
      return;
    }
    if (s.phase === 'edges' && m.i === ACAL_EDGES) {
      if (m.ok && Array.isArray(m.edges))
        s.edges = m.edges.filter((p) => Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]));
      acalFinish();
      return;
    }
    if (s.phase !== 'point' || m.i !== s.i) return;
    if (m.ok && num(m.nx) && num(m.ny)) {
      {
        const r = viewRect();
        s.moved = Math.max(
          s.moved,
          Math.abs(r.l - s.rect.l),
          Math.abs(r.t - s.rect.t),
          Math.abs(r.w - s.rect.w),
          Math.abs(r.h - s.rect.h),
        );
      }
      s.cam.push([m.nx, m.ny]);
      s.canv.push(acalTarget(s.i));
      (s.gi || (s.gi = [])).push(s.i);
      if (num(m.fw) && num(m.fh) && m.fh > 0) s.aspect = m.fw / m.fh;
      acalNext(now);
    } else if (++s.tries < 2) {
      s.t = now;
      s.sent = false;
    } // try this point once more
    else {
      s.missed.push(String(m.reason || 'niet gezien'));
      acalNext(now);
    }
  }
  function drawAutoCal(c) {
    const s = calib;
    c.save();
    c.fillStyle = '#000';
    c.fillRect(0, 0, W, H); // nothing else may change on the field while measuring
    if (s.phase === 'point') {
      const [x, y] = acalTarget(s.i);
      c.fillStyle = '#fff';
      c.fillRect(x - ACAL_SIZE / 2, y - ACAL_SIZE / 2, ACAL_SIZE, ACAL_SIZE);
    }
    if (s.phase === 'edges') {
      c.fillStyle = '#bbb';
      c.fillRect(0, 0, W, H);
    } // whole field lit (grey: less glare than white)
    c.restore();
  }
  function calSample(o) {
    const s = calib,
      now = performance.now();
    if (!o) {
      s.buf = [];
      s.seen = false;
      return;
    }
    s.seen = true;
    s.near = s.pts.some(([x, y]) => Math.hypot(o.nx - x, o.ny - y) < CAL_MOVE); // still on the previous target
    if (s.near) {
      s.buf = [];
      return;
    }
    s.buf.push([o.nx, o.ny, now]);
    let i = s.buf.length - 1;
    while (i > 0 && Math.hypot(s.buf[i - 1][0] - o.nx, s.buf[i - 1][1] - o.ny) <= CAL_STILL) i--; // moving restarts the countdown
    s.buf = s.buf.slice(i);
    if (now - s.buf[0][2] < CAL_HOLD) return;
    const n = s.buf.length;
    s.pts.push([s.buf.reduce((a, p) => a + p[0], 0) / n, s.buf.reduce((a, p) => a + p[1], 0) / n]);
    s.buf = [];
    if (typeof tone === 'function') tone(660 + s.pts.length * 90, 0.1);
    if (s.pts.length < 4) return;
    const c = makeCal(s.pts);
    if (c) c.rect = viewRect();
    calib = null;
    if (c) {
      cal = c;
      saveCal();
      setObjs(objs);
      console.info('[camera] kalibratie opgeslagen', c.pts);
      if (typeof toast === 'function') sysToast('<i>🎯</i>Camera gekalibreerd');
    } else if (typeof toast === 'function')
      sysToast(
        '<i>⚠️</i><div>Kalibratie mislukt<small>De vier punten waren niet goed te onderscheiden. Druk K om opnieuw te beginnen.</small></div>',
      );
  }
  document.addEventListener('keydown', (e) => {
    if (
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]'))
    )
      return;
    if (e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      if (e.shiftKey) startCal();
      else startAutoCal();
    } // Shift+K: manual (object on 4 targets)
    else if (cal && !calib && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      const st = e.shiftKey ? 5 : 1,
        f = { ...fine };
      if (e.key === 'ArrowLeft') f.dx -= st;
      if (e.key === 'ArrowRight') f.dx += st;
      if (e.key === 'ArrowUp') f.dy -= st;
      if (e.key === 'ArrowDown') f.dy += st;
      setFine(f, 'pijltjes: verschuiven');
    } else if (cal && !calib && (e.key === 'n' || e.key === 'N' || e.key === 'm' || e.key === 'M')) {
      e.preventDefault();
      const f = { ...fine };
      f.s = Math.round((f.s + (e.key.toLowerCase() === 'n' ? -0.01 : 0.01)) * 100) / 100;
      setFine(f, 'N/M: kleiner/groter');
    } else if (cal && !calib && e.key === '0') {
      e.preventDefault();
      setFine({ dx: 0, dy: 0, s: 1 }, 'teruggezet');
    }
    else if (e.key === 'Escape' && calib) {
      e.preventDefault();
      stopCal();
    } else if (BRIDGE_KEYS.includes(e.key)) {
      // camera settings from the game window: forwarded to camera_bridge.py
      e.preventDefault();
      if (!ws || ws.readyState !== 1) {
        if (typeof toast === 'function') sysToast('<i>📷</i>Camera niet verbonden');
        return;
      }
      ws.send(JSON.stringify({ type: 'key', key: e.key }));
      if (e.key === 'b' || e.key === 'B') {
        if (typeof toast === 'function')
          sysToast(
            '<i>📷</i><div>Referentie vastgelegd<small>Wat nu in beeld is, telt niet als blok.</small></div>',
          );
      } else expoAsked = performance.now(); // the next message shows the new exposure
    }
  });

  function connect() {
    if (ws || retryT) return; // never two connections or retry attempts at the same time
    let s;
    try {
      s = new WebSocket(URL_);
    } catch (e) {
      schedule();
      return;
    }
    ws = s;
    s.onopen = () => {
      if (ws !== s) return;
      connected = true;
      retryMs = RETRY_MIN;
      lastMsg = performance.now();
      status('on');
      console.info('[camera] verbonden met', URL_);
    };
    s.onmessage = (e) => {
      if (ws === s) receive(e.data);
    };
    s.onerror = () => {}; // 'close' always follows; reconnecting happens there
    s.onclose = () => {
      if (ws !== s) return;
      if (connected) console.info('[camera] verbinding verbroken');
      ws = null;
      connected = false;
      setObjs([]);
      status('off');
      schedule();
    };
  }
  function schedule() {
    if (retryT) return;
    retryT = setTimeout(() => {
      retryT = null;
      connect();
    }, retryMs);
    retryMs = Math.min(RETRY_MAX, retryMs * 2);
  }

  function receive(data) {
    let m;
    try {
      m = JSON.parse(data);
    } catch (e) {
      return;
    }
    if (m && typeof m === 'object' && m.type === 'cal') {
      lastMsg = performance.now();
      onCalMsg(m);
      return;
    } // calibration reply
    if (!m || typeof m !== 'object' || typeof m.detected !== 'boolean') return;
    lastMsg = performance.now();
    raw = m;
    if (
      typeof m.exposure === 'string' &&
      expoAsked &&
      m.exposure !== expoShown &&
      performance.now() - expoAsked < 3000
    ) {
      expoShown = m.exposure;
      expoAsked = 0;
      if (typeof toast === 'function') sysToast(`<i>📷</i>${m.exposure.replace(/[<>&]/g, '')}`);
    } else if (typeof m.exposure === 'string' && !expoShown) expoShown = m.exposure;
    let list = [];
    if (m.detected) {
      const pt = (v) =>
        Array.isArray(v) &&
        v.length === 2 &&
        num(v[0]) &&
        num(v[1]) &&
        Math.abs(v[0] - 0.5) < 1 &&
        Math.abs(v[1] - 0.5) < 1
          ? [v[0], v[1]]
          : null;
      if (Array.isArray(m.objects))
        list = m.objects
          .filter((o) => o && inRange(o.nx, o.ny))
          .map((o, i) => ({
            id: String(o.id ?? i),
            color: String(o.color ?? ''),
            nx: c01(o.nx),
            ny: c01(o.ny),
            angle: num(o.angle) ? o.angle : null,
            area: num(o.area) ? o.area : 0,
            kind: CHIPS[o.kind] || o.kind === 'block' ? o.kind : 'probe',
            rim: pt(o.rim),
            head: pt(o.head),
            held: o.held === true,
            corners:
              Array.isArray(o.corners) && o.corners.length === 4 && o.corners.every((c) => pt(c))
                ? o.corners.map(pt)
                : null,
          }));
      else if (inRange(m.nx, m.ny))
        list = [{ id: '0', color: '', nx: c01(m.nx), ny: c01(m.ny), angle: null, area: 0 }];
    }
    if (calib && !calib.auto)
      calSample(list.find((o) => o.kind === 'block' || o.kind === 'probe') || list[0] || null); // manual calibration with the white block
    setObjs(list);
  }
  function setObjs(list) {
    objs = list
      .map((o) => {
        const p = toCanvas(o.nx, o.ny);
        if (!p) return null;
        const q = { ...o, x: p[0], y: p[1] };
        if (CHIPS[o.kind]) {
          // size and heading via the same calibration as the position (covers perspective and mirroring)
          const c = mapRaw(o.nx, o.ny),
            rim = o.rim && mapRaw(o.rim[0], o.rim[1]),
            hd = o.head && mapRaw(o.head[0], o.head[1]);
          q.r = c && rim ? Math.min(160, Math.max(12, Math.hypot(rim[0] - c[0], rim[1] - c[1]))) : 34;
          q.a =
            c && hd && Math.hypot(hd[0] - c[0], hd[1] - c[1]) > 1
              ? ((Math.atan2(hd[1] - c[1], hd[0] - c[0]) * 180) / Math.PI + 360) % 360
              : null;
        }
        if (o.kind === 'block') {
          const cs = o.corners && o.corners.map((c) => mapRaw(c[0], c[1]));
          if (!cs || cs.some((c) => !c)) return null;
          // rectangle from the (perspective) quadrilateral: average opposite edges
          const ux = (cs[1][0] - cs[0][0] + cs[2][0] - cs[3][0]) / 2,
            uy = (cs[1][1] - cs[0][1] + cs[2][1] - cs[3][1]) / 2;
          const vx = (cs[3][0] - cs[0][0] + cs[2][0] - cs[1][0]) / 2,
            vy = (cs[3][1] - cs[0][1] + cs[2][1] - cs[1][1]) / 2;
          const L = Math.hypot(ux, uy) || 1,
            ar = Math.atan2(uy, ux);
          q.x = cs.reduce((a, c) => a + c[0], 0) / 4;
          q.y = cs.reduce((a, c) => a + c[1], 0) / 4;
          q.hw = L / 2;
          q.hh = Math.abs(-vx * Math.sin(ar) + vy * Math.cos(ar)) / 2;
          q.ar = ar;
        }
        return q;
      })
      .filter(Boolean);
    if (objs.some((o) => o.kind === 'probe')) lastSeen = performance.now();
    syncChips(performance.now());
    syncWalls(performance.now());
    // The bridge already holds objects through short detection gaps and sends them in every message,
    // so an object that is missing from a message is really gone (no timeout needed; a stalled bridge is
    // handled by STALE). Timeouts would make walls flicker when messages arrive slowly.
    const present = new Set(objs.map((o) => o.id));
    if (!calib) {
      for (const [id, c] of chips) if (!present.has(id)) c.seen = -Infinity;
      // walls are kept a moment (WALL_KEEP_MS): a blinking detection must not make the block blink in the game
      for (const [id, w] of walls) if (!present.has(id) && w.gone == null) w.gone = performance.now();
    }
    listeners.forEach((f) => {
      try {
        f(objs);
      } catch (e) {
        console.error(e);
      }
    });
  }

  // ---- Chips -> blocks in the simulation ----
  function syncChips(now) {
    if (calib) return; // positions are not reliable during calibration
    for (const o of objs) {
      if (!CHIPS[o.kind]) continue;
      let c = chips.get(o.id);
      if (!c) {
        c = {
          kind: o.kind,
          b: {
            id: ++bid,
            t: CHIPS[o.kind].t,
            x: o.x,
            y: o.y,
            a: o.a ?? 90,
            alt: 0,
            cam: o.kind,
            R: o.r + CHIP_PAD,
            inA: 90,
            acc: 0,
          },
        };
        chips.set(o.id, c);
        touch(true);
      }
      const b = c.b;
      let moved = false;
      if (Math.hypot(o.x - b.x, o.y - b.y) > CHIP_POS_DB) {
        b.x = o.x;
        b.y = o.y;
        moved = true;
      }
      if (o.a != null && angDiff(o.a, b.a) > CHIP_ANG_DB) {
        b.a = o.a;
        moved = true;
      }
      b.R = o.r + CHIP_PAD;
      c.r = o.r;
      c.seen = now;
      c.held = o.held;
      if (moved) touch(true); // physical play counts as activity (no idle reset)
    }
  }
  function updateChips(now) {
    for (const [id, c] of chips) {
      const b = c.b,
        gone = now - c.seen > CHIP_GRACE;
      c.wet = Z.water.some((r) => inRect(b.x, b.y, r)); // the existing rule: in the construction zone only a plank works
      const on = !gone && !c.wet && !calib,
        i = blocks.indexOf(b);
      if (on && i < 0) blocks.push(b);
      else if (!on && i >= 0) blocks.splice(i, 1); // blocks is replaced on a new zone: re-added here
      if (gone) chips.delete(id);
    }
  }
  // Do two rotated rectangles (x, y, hw, hh, ar) overlap? Separating axis test; each is shrunk a little so that
  // blocks lying against each other do not count. Paper blocks cannot lie inside each other: such a shape is noise.
  function wallsOverlap(a, b) {
    const shrink = (r) => {
      const d = WALL_OVERLAP_IN * Math.min(r.hw, r.hh);
      return { x: r.x, y: r.y, hw: Math.max(1, r.hw - d), hh: Math.max(1, r.hh - d), c: Math.cos(r.ar), s: Math.sin(r.ar) };
    };
    const A = shrink(a),
      B = shrink(b);
    const dx = B.x - A.x,
      dy = B.y - A.y;
    for (const [ax, ay] of [[A.c, A.s], [-A.s, A.c], [B.c, B.s], [-B.s, B.c]]) {
      const ra = A.hw * Math.abs(A.c * ax + A.s * ay) + A.hh * Math.abs(-A.s * ax + A.c * ay);
      const rb = B.hw * Math.abs(B.c * ax + B.s * ay) + B.hh * Math.abs(-B.s * ax + B.c * ay);
      if (Math.abs(dx * ax + dy * ay) > ra + rb) return false; // a gap on this axis
    }
    return true;
  }
  function overlapsOther(geo, self) {
    for (const v of walls.values()) if (v !== self && v.x != null && wallsOverlap(geo, v)) return true;
    return false;
  }
  function syncWalls(now) {
    if (calib) return;
    for (const o of objs) {
      if (o.kind !== 'block') continue;
      let w = walls.get(o.id);
      if (!w) {
        // a new bridge id on the spot of a wall that is (just) lost: the same block, keep the wall as it is
        for (const [id, v] of walls) {
          const missing = v.gone != null || !objs.some((p) => p.id === id);
          if (missing && Math.hypot(o.x - v.x, o.y - v.y) < Math.max(v.hh, 0.5 * v.hw) && Math.abs(o.hw - v.hw) < 0.4 * v.hw) {
            walls.delete(id);
            walls.set(o.id, v);
            w = v;
            break;
          }
        }
      }
      const fresh = !w;
      if (!w) {
        // a new block inside (or over) a block that is already there cannot be real: ignore it
        if (overlapsOther(o, null)) continue;
        w = {};
        walls.set(o.id, w);
      }
      w.gone = null;
      // running average of what the camera sees: noise averages out, a real move comes through within ~0.5 s
      const k = fresh || !w.avg ? 1 : 1 - Math.exp(-Math.max(1, now - w.avgT) / WALL_AVG_MS);
      if (!w.avg) w.avg = { x: o.x, y: o.y, hw: o.hw, hh: o.hh, c2: Math.cos(2 * o.ar), s2: Math.sin(2 * o.ar) };
      const m = w.avg;
      m.x += (o.x - m.x) * k;
      m.y += (o.y - m.y) * k;
      m.hw += (o.hw - m.hw) * k;
      m.hh += (o.hh - m.hh) * k;
      m.c2 += (Math.cos(2 * o.ar) - m.c2) * k;
      m.s2 += (Math.sin(2 * o.ar) - m.s2) * k;
      m.ar = Math.atan2(m.s2, m.c2) / 2; // 0 and 180 degrees are the same rectangle
      w.avgT = now;
      const settled = !fresh && now - w.still >= WALL_SETTLE_MS;
      const shift = fresh ? Infinity : Math.hypot(m.x - w.x, m.y - w.y),
        size = fresh ? Infinity : Math.max(Math.abs(m.hw - w.hw) / w.hw, Math.abs(m.hh - w.hh) / w.hh),
        turn = fresh ? Infinity : angDiff(((m.ar * 180) / Math.PI) * 2, ((w.ar * 180) / Math.PI) * 2) / 2;
      // a real move: clearly shifted, resized or turned (camera noise stays well below this)
      const real = fresh || shift > WALL_MOVE_FRAC * Math.min(w.hw, w.hh) || size > WALL_SIZE_FRAC || turn > WALL_TURN_DB;
      if (real) w.still = now; // settles again WALL_SETTLE_MS after the last real move
      // while it is being put down: follow with the small dead bands; once settled: only a real move counts
      let move = settled
        ? real
        : fresh || shift > CHIP_POS_DB || Math.abs(m.hw - w.hw) > CHIP_POS_DB || Math.abs(m.hh - w.hh) > CHIP_POS_DB || turn > CHIP_ANG_DB;
      // a move that would push it into another block is noise as well: the wall stays where it is
      if (move && !fresh && overlapsOther(m, w)) move = false;
      if (move) {
        Object.assign(w, {
          x: m.x,
          y: m.y,
          hw: m.hw,
          hh: m.hh,
          ar: m.ar,
          cs: Math.cos(m.ar),
          sn: Math.sin(m.ar),
        });
        if (fresh) w.born = now;
        wallsVer++;
        touch(true);
      }
      w.seen = now;
      w.held = o.held;
    }
  }
  function updateWalls(now) {
    for (const [id, w] of walls)
      if (calib || (w.gone != null && now - w.gone > WALL_KEEP_MS) || now - w.seen > CHIP_GRACE) {
        walls.delete(id);
        wallsVer++;
        if (!calib) touch(true); /* taking a block away is play too */
      }
  }
  // Flow movement (FLOW.on): a white block is a solid surface (see rectCollide in the main script).
  function flowCollide(pp) {
    for (const [id, w] of walls) rectCollide(pp, w, id);
  } // shared with the level walls (main script)
  // Called by the simulation for every person, every frame (after moving): bounce off the white blocks.
  // BOUNCE.on=false gives the old behaviour: walk along the edge.
  function bounceOff(pp) {
    for (const w of walls.values()) bounceRect(pp, w);
  } // shared with the level walls (main script)
  function collide(pp) {
    if (BOUNCE.on) return bounceOff(pp);
    if (pp.wall && (!walls.has(pp.wall) || angDiff(pp.a, pp.slideA) > 30)) {
      // wall removed, or a chip gave a new direction meanwhile
      if (walls.has(pp.wall)) pp.wantA = null;
      else pp.a = pp.wantA;
      pp.wall = null;
      pp.wantA = null;
    }
    for (const [id, w] of walls) {
      const dx = pp.x - w.x,
        dy = pp.y - w.y;
      let lx = dx * w.cs + dy * w.sn,
        ly = -dx * w.sn + dy * w.cs; // person in the wall's own axes
      const ex = w.hw + WALL.pad,
        ey = w.hh + WALL.pad;
      const inside = Math.abs(lx) < ex && Math.abs(ly) < ey;
      if (!inside) {
        if (pp.wall === id) {
          // walking along this wall: past the end of the edge -> continue in the old direction
          const along = pp.wallAxis === 'x' ? Math.abs(ly) >= ey : Math.abs(lx) >= ex;
          const want = rad(pp.wantA),
            wx = Math.cos(want) * w.cs + Math.sin(want) * w.sn,
            wy = -Math.cos(want) * w.sn + Math.sin(want) * w.cs;
          const away = pp.wallAxis === 'x' ? wx * Math.sign(lx) > 0.2 : wy * Math.sign(ly) > 0.2; // the old direction no longer points into the wall
          const off = pp.wallAxis === 'x' ? Math.abs(lx) - ex : Math.abs(ly) - ey; // drifted away from the edge
          if (along || away || off > 10) {
            pp.a = pp.wantA;
            pp.wall = null;
            pp.wantA = null;
          }
        }
        continue; // not touching
      }
      // inside (also when the wall itself just moved over the person): push out to the nearest edge
      if (pp.wall !== id) {
        pp.wantA = pp.wall ? pp.wantA : pp.a;
        pp.wall = id;
        pp.slide = 0;
      }
      const want = rad(pp.wantA),
        wx = Math.cos(want) * w.cs + Math.sin(want) * w.sn,
        wy = -Math.cos(want) * w.sn + Math.sin(want) * w.cs;
      let tx = 0,
        ty = 0;
      if (ex - Math.abs(lx) < ey - Math.abs(ly)) {
        // closest to a short/long side along x: push out in x, walk along y
        lx = Math.sign(lx || 1) * ex;
        pp.wallAxis = 'x';
        ty = Math.abs(wy) > 0.25 ? Math.sign(wy) : pp.slide || (pp.slide = ly >= 0 ? 1 : -1);
      } else {
        ly = Math.sign(ly || 1) * ey;
        pp.wallAxis = 'y';
        tx = Math.abs(wx) > 0.25 ? Math.sign(wx) : pp.slide || (pp.slide = lx >= 0 ? 1 : -1);
      } // head-on: go around the nearest end
      pp.x = w.x + lx * w.cs - ly * w.sn;
      pp.y = w.y + lx * w.sn + ly * w.cs;
      pp.a = pp.slideA = (Math.atan2(tx * w.sn + ty * w.cs, tx * w.cs - ty * w.sn) * 180) / Math.PI; // walk along the edge
    }
  }
  // Outline around every detected white block: shows the player the block is seen (same style as the chips).
  // It pops in when the block is placed and is dashed while a hand is on the block. Blue (saturated) and with a
  // gap around the paper, so the camera never mistakes the outline for part of the white block.
  function drawWalls(c) {
    const now = performance.now(),
      gap = 4; // outline just outside the paper edge (the paper itself covers the screen underneath)
    for (const w of walls.values()) {
      const k = Math.min(1, (now - (w.born || 0)) / 250),
        grow = (1 - k) * 14; // pop-in after placing
      c.save();
      c.translate(w.x, w.y);
      c.rotate(w.ar);
      c.globalAlpha = k;
      const x = -w.hw - gap - grow,
        y = -w.hh - gap - grow,
        ww = (w.hw + gap + grow) * 2,
        hh = (w.hh + gap + grow) * 2;
      c.lineWidth = 6;
      c.strokeStyle = VIS.shade;
      c.beginPath();
      c.roundRect(x, y, ww, hh, 10);
      c.stroke();
      c.lineWidth = 2.5;
      c.strokeStyle = w.held ? VIS.held : VIS.line;
      if (w.held) c.setLineDash([7, 7]);
      c.beginPath();
      c.roundRect(x, y, ww, hh, 10);
      c.stroke();
      c.setLineDash([]);
      c.restore();
    }
  }
  // Split branch for a chip, called by the simulation when a person reaches it.
  function splitTurn(b, pp) {
    const cfg = CHIPS.split,
      d = ((((pp.a - b.inA) % 360) + 540) % 360) - 180;
    b.inA += d * 0.2; // smoothed incoming direction, for the visual
    b.acc += cfg.ratio;
    if (b.acc >= 1) {
      b.acc -= 1;
      return cfg.turns[0];
    }
    return cfg.turns[1];
  }
  // Visuals: blue/navy only. Red, yellow, green and white are detection colors and could be seen as a chip.
  function chevrons(c, x, y, ang, from, len, t, alpha) {
    const a = (ang * Math.PI) / 180,
      ca = Math.cos(a),
      sa = Math.sin(a),
      gap = 26,
      off = (t / 22) % gap;
    for (let s = from + off; s < from + len; s += gap) {
      const px = x + ca * s,
        py = y + sa * s,
        f = Math.min(1, (s - from) / 18, (from + len - s) / 30);
      c.save();
      c.globalAlpha = alpha * f;
      c.translate(px, py);
      c.rotate(a);
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(-6, -8);
      c.lineTo(3, 0);
      c.lineTo(-6, 8);
      c.lineWidth = 8;
      c.strokeStyle = VIS.shade;
      c.stroke();
      c.lineWidth = 4;
      c.strokeStyle = VIS.line;
      c.stroke();
      c.restore();
    }
  }
  function drawChips(c, t) {
    for (const ch of chips.values()) {
      const b = ch.b,
        r = ch.r + 10,
        live = !ch.held && !ch.wet;
      c.save();
      c.lineWidth = 6;
      c.strokeStyle = VIS.shade;
      c.beginPath();
      c.arc(b.x, b.y, r, 0, 7);
      c.stroke();
      c.lineWidth = 2.5;
      c.strokeStyle = live ? VIS.line : VIS.held;
      if (!live) c.setLineDash([7, 7]);
      c.beginPath();
      c.arc(b.x, b.y, r, 0, 7);
      c.stroke();
      c.setLineDash([]);
      if (ch.wet) {
        const y = b.y + r + 34 < H ? b.y + r + 28 : b.y - r - 28;
        pill(c, 'In de afgezette zone werkt alleen een plank', Math.min(W - 220, Math.max(220, b.x)), y);
      } else if (ch.kind === 'redirect') chevrons(c, b.x, b.y, b.a, r + 4, 120, t, 0.9);
      else {
        const inA = b.inA,
          cfg = CHIPS.split;
        {
          const a = ((inA + 180) * Math.PI) / 180;
          chevrons(c, b.x + Math.cos(a) * (r + 70), b.y + Math.sin(a) * (r + 70), inA, 0, 60, t, 0.3);
        } // where people come from (fainter, pointing at the chip)
        cfg.turns.forEach((tr, i) => {
          const share = i ? 1 - cfg.ratio : cfg.ratio;
          if (share > 0) chevrons(c, b.x, b.y, inA + tr, r + 4, 110, t, 0.35 + 0.55 * Math.min(1, share * 2));
        });
      }
      c.restore();
    }
  }

  // Thin ring just outside the physical object. No white: the bridge detects white, so a white ring
  // next to the object would merge with it. Teal = live detection, grey dashed = detection lost (fading out).
  function cursor(c, x, y, a, live) {
    c.save();
    c.globalAlpha = a;
    c.lineWidth = 6;
    c.strokeStyle = 'rgba(34,52,79,.45)';
    c.beginPath();
    c.arc(x, y, ringR, 0, 7);
    c.stroke();
    c.lineWidth = 2.5;
    c.strokeStyle = live ? '#23A99A' : '#9AA3AF';
    if (!live) c.setLineDash([8, 8]);
    c.beginPath();
    c.arc(x, y, ringR, 0, 7);
    c.stroke();
    c.restore();
  }
  function pill(c, txt, x, y) {
    c.font = '700 18px "Baloo 2",sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const w = c.measureText(txt).width + 32;
    c.fillStyle = 'rgba(34,52,79,.88)';
    c.beginPath();
    c.roundRect(x - w / 2, y - 20, w, 40, 20);
    c.fill();
    c.fillStyle = '#fff';
    c.fillText(txt, x, y + 1);
  }
  function drawCal(c, now) {
    const tg = targets(),
      i = calib.pts.length;
    c.save();
    tg.forEach(([x, y], k) => {
      if (k < i) {
        c.fillStyle = '#23A99A';
        c.beginPath();
        c.arc(x, y, 14, 0, 7);
        c.fill();
        c.fillStyle = '#fff';
        c.font = '800 16px sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('✓', x, y + 1);
        return;
      }
      const on = k === i;
      c.globalAlpha = on ? 1 : 0.45;
      c.lineWidth = on ? 3 : 2;
      c.strokeStyle = 'rgba(34,52,79,.5)';
      c.lineWidth += 3;
      c.beginPath();
      c.arc(x, y, ringR, 0, 7);
      c.stroke();
      c.lineWidth -= 3;
      c.strokeStyle = '#FF6B5B';
      c.setLineDash([10, 8]);
      c.beginPath();
      c.arc(x, y, ringR, 0, 7);
      c.stroke();
      c.setLineDash([]);
      c.beginPath();
      c.moveTo(x - 18, y);
      c.lineTo(x + 18, y);
      c.moveTo(x, y - 18);
      c.lineTo(x, y + 18);
      c.stroke();
      c.fillStyle = '#FF6B5B';
      c.font = '800 22px "Baloo 2",sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(k + 1, x + ringR * 0.72, y - ringR * 0.72);
      if (on && calib.buf.length) {
        const p = Math.min(1, (now - calib.buf[0][2]) / CAL_HOLD);
        c.strokeStyle = '#23A99A';
        c.lineWidth = 6;
        c.beginPath();
        c.arc(x, y, ringR, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
        c.stroke();
      }
      c.globalAlpha = 1;
    });
    const step = `Kalibratie ${i + 1}/4: `;
    pill(
      c,
      (!connected
        ? 'Kalibratie: wacht op camera_bridge.py…'
        : calib.near
          ? step + 'verplaats het doosje naar doel ' + (i + 1)
          : calib.buf.length
            ? step + 'stil houden…'
            : step + 'leg het doosje op doel ' + (i + 1)) + '  ·  Esc = stoppen',
      W / 2,
      H / 2,
    );
    c.restore();
  }
  function hover(c, b, a) {
    // phase 2 preparation: show which game block is under the cursor (visual only)
    c.save();
    c.globalAlpha = a * 0.9;
    c.lineWidth = 4;
    c.strokeStyle = '#FFC93C';
    c.setLineDash([10, 8]);
    c.translate(b.x, b.y);
    if (b.t === 'bridge') {
      c.rotate((b.a * Math.PI) / 180);
      c.beginPath();
      c.roundRect(-PLANK_L / 2 - 8, -PLANK_W / 2 - 8, PLANK_L + 16, PLANK_W + 16, 10);
    } else {
      c.beginPath();
      c.arc(0, 0, 40, 0, 7);
    }
    c.stroke();
    c.restore();
  }

  function debugInfo(c) {
    // raw input: helps verify mirroring/scaling
    const p = objs[0],
      txt = !connected
        ? 'camdebug: niet verbonden'
        : !raw
          ? 'camdebug: nog geen bericht'
          : `camdebug: detected=${raw.detected} nx=${num(raw.nx) ? raw.nx.toFixed(3) : raw.nx} ny=${num(raw.ny) ? raw.ny.toFixed(3) : raw.ny}` +
            (p ? ` → canvas ${Math.round(p.x)}, ${Math.round(p.y)} van ${W}×${H}` : '') +
            ` · kalibratie ${cal ? 'aan' : 'uit'}` +
            (rectShift() != null
              ? ` · veld verschoven ${Math.round(rectShift())} px t.o.v. kalibratie`
              : '') +
            [...chips.values()]
              .map(
                (ch) =>
                  ` · ${ch.kind === 'split' ? 'splits' : 'stroom ' + Math.round(ch.b.a) + '°'} r=${Math.round(ch.r)}${ch.held ? ' (vast)' : ''}`,
              )
              .join('');
    c.save();
    c.font = '700 16px "Baloo 2",sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    const w = c.measureText(txt).width + 24;
    c.fillStyle = 'rgba(34,52,79,.85)';
    c.beginPath();
    c.roundRect(52, 10, w, 34, 10);
    c.fill();
    c.fillStyle = '#fff';
    c.fillText(txt, 64, 28);
    if (p) {
      c.fillStyle = '#23A99A';
      c.beginPath();
      c.arc(p.x, p.y, 5, 0, 7);
      c.fill();
    } // unsmoothed position
    c.restore();
  }
  function draw(c, t) {
    try {
      const dt = Math.min(0.1, Math.max(0, (t - (lastDraw || t)) / 1000)),
        now = performance.now();
      lastDraw = t;
      if (now - lastMsg > STALE) {
        if (connected && objs.length) setObjs([]);
        if (calib && !calib.auto) calSample(null);
      } // bridge stalled: show nothing
      updateChips(now);
      updateWalls(now);
      status(calib ? 'cal' : !connected ? 'off' : objs.length ? 'seen' : 'on');
      ringR = (RING_PX * W) / Math.max(1, cv.getBoundingClientRect().width); // screen px -> canvas units (CSS scaling)
      if (debug) debugInfo(c);
      if (calib) {
        if (calib.auto) {
          acalTick(now);
          if (calib) drawAutoCal(c);
        } else drawCal(c, now);
        return;
      }
      drawWalls(c);
      drawChips(c, t);
      const p = objs.find((o) => o.kind === 'probe'); // the white test object drives the cursor; chips act on the simulation
      if (p) {
        if (!cur || Math.hypot(p.x - cur.x, p.y - cur.y) > ringR * 2)
          cur = { x: p.x, y: p.y, a: cur ? cur.a : 0 }; // big jump: no gliding across the board
        else {
          const k = 1 - Math.exp(-dt * 18);
          cur.x += (p.x - cur.x) * k;
          cur.y += (p.y - cur.y) * k;
        }
        cur.a = Math.min(1, cur.a + dt * 8);
        cur.live = true;
      } else if (cur && now - lastSeen > LOST_GRACE) {
        cur.live = false;
        cur.a -= (dt * 1000) / FADE_MS;
        if (cur.a <= 0) cur = null;
      }
      if (!cur) return;
      const b = blockAt(cur.x, cur.y);
      if (b) hover(c, b, cur.a);
      cursor(c, cur.x, cur.y, cur.a, cur.live);
    } catch (e) {
      if (!failed) {
        failed = true;
        console.error('[camera] overlay-fout, game loopt door:', e);
      }
    }
  }
  // Does the object (cursor ring) cover this area? Used to keep game texts out from under the object.
  const hitBox = (cx, cy, rr, x, y, w, h) => cx + rr > x && cx - rr < x + w && cy + rr > y && cy - rr < y + h;
  const overlaps = (x, y, w, h) =>
    (!!cur && cur.a > 0.1 && hitBox(cur.x, cur.y, ringR, x, y, w, h)) ||
    [...chips.values()].some((ch) => hitBox(ch.b.x, ch.b.y, ch.r + 16, x, y, w, h)) ||
    [...walls.values()].some((wl) => hitBox(wl.x, wl.y, Math.hypot(wl.hw, wl.hh) + 12, x, y, w, h));
  function coversScreen(r) {
    if ((!cur || cur.a <= 0.1) && !chips.size && !walls.size) return false;
    const b = cv.getBoundingClientRect(),
      sx = b.width / W,
      sy = b.height / H;
    return overlaps((r.left - b.left) / sx, (r.top - b.top) / sy, r.width / sx, r.height / sy);
  }

  cal = loadCal(); // after all helpers above are defined
  connect();
  if (/[?&]camcal\b/.test(location.search)) startCal(); // index.html?camcal starts calibration right away
  return {
    _calMath: { fitCal, makeCal, applyCal, acalTarget, ACAL_GRID }, // for tests
    draw,
    toCanvas,
    overlaps,
    coversScreen,
    splitTurn,
    collide,
    flowCollide,
    wallsVer: () => wallsVer,
    wallList: () => [...walls.values()],
    physicalCount: () => chips.size + walls.size,
    setDebug: (v) => {
      debug = !!v;
    },
    calibrate: startCal,
    resetCalibration: () => {
      cal = null;
      saveCal();
    },
    state: () => ({
      connected,
      calibrated: !!cal,
      calibrating: !!calib,
      objects: objs.map((o) => ({ ...o })),
      cursor: cur ? { x: cur.x, y: cur.y, live: !!cur.live, a: cur.a } : null,
      ringR,
      chips: [...chips.entries()].map(([id, ch]) => ({
        id,
        kind: ch.kind,
        x: ch.b.x,
        y: ch.b.y,
        angle: ch.b.a,
        r: ch.r,
        held: !!ch.held,
        active: blocks.includes(ch.b),
      })),
      walls: [...walls.entries()].map(([id, w]) => ({
        id,
        x: w.x,
        y: w.y,
        length: 2 * w.hw,
        width: 2 * w.hh,
        angle: ((w.ar * 180) / Math.PI + 360) % 180,
        held: !!w.held,
      })),
    }),
    onUpdate: (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
  };
})();
