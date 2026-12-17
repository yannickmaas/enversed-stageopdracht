import argparse
import asyncio
import json
import os
import sys
import threading
import time

import cv2
import numpy as np
import websockets

# ============================================================
# Configuration
# ============================================================
CAMERA_INDEX = 0
FRAME_WIDTH = 1280
FRAME_HEIGHT = 720
MIRROR_X = False          # True if left/right is swapped relative to the table
FLIP_Y = False            # True if top/bottom is swapped (camera mounted upside down)
SHOW_PREVIEW = True       # camera window + mask window for debugging

# Exposure: how much light the webcam collects. With automatic exposure the webcam
# brightens the image until the bright monitor and the chips clip to (almost) white,
# which destroys exactly the colors the detection needs. Manual exposure keeps them.
# Adjust live in the camera window with [ and ] (or - and +); the last values are
# saved in camera_settings.json and used on the next start.
EXPOSURE_AUTO = False     # True = let the webcam decide (old behavior)
EXPOSURE = -6             # Windows (DirectShow/MSMF): 2^EXPOSURE seconds; -6 = 1/64 s. Lower = darker
GAIN = 0                  # amplification; 0 = none (least noise). None = leave the webcam setting alone
BRIGHTNESS = 1.4          # fine adjustment in software (x1.0 .. x3.0, steps of 0.1 with , and .):
                          # between two exposure steps; safe because nothing is clipped at the sensor
SETTINGS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "camera_settings.json")
CLIPPED_WARN = 0.05       # warn in the preview when more than 5% of the pixels are overexposed

HOST = "127.0.0.1"
PORT = 8765
SEND_HZ = 30              # maximum number of messages per second to the browser

# Original detection values for the white test object.
BRIGHTNESS_MIN = 200
SATURATION_MAX = 145
MIN_AREA = 3000
MAX_AREA = 150000
SOLIDITY_MIN = 0.70
# White blocks (a strip of paper): a wall in the game. People bump into it and walk
# around it, then continue in their own direction. Shape checks on the rotated rectangle,
# so a block may lie at any angle.
BLOCK_ASPECT_MAX = 8.0     # long side / short side
BLOCK_RECT_MIN = 0.75      # area / area of the rotated bounding rectangle (it must be rectangular)
BLOCK_CONTRAST_MIN = 40    # a block must be this much brighter (V, 0..255) than the screen right around it
BLOCK_CLIPPED_MAX = 0.30   # more overexposed pixels than this: a reflection of a lamp/window (a shiny strip may have a few)
HALO_CLIPPED_MAX = 0.06    # overexposed pixels right around a candidate: it is the glow of a lamp reflection, not a block
GLOW_SPREAD_MAX = 45       # paper and the strip are evenly lit; a lamp reflection is a few bright streaks in a fading glow.
                           # More than this difference (V) between the median and the darkest 10% inside: a glow, not a block
GLOW_BRIGHT_MIN = 0.25     # ... and at least this share of it is (almost) as bright as its brightest part: the lamp itself
CLIP_LEVEL = 245           # a pixel counts as overexposed from this value (some webcams top out below 255)
REFERENCE_DIFF_MIN = 35    # with a reference image (key B): a block must differ this much from the empty field
# Grey blocks (a long light-grey strip, e.g. aluminium or grey plastic): also a wall in the game.
# Grey is not brighter than a light screen, so besides the white check above a block may also stand
# out by being clearly less colourful (lower saturation) than the screen right around it.
GREY_V_MIN = 110            # minimum brightness (V) of a grey block
GREY_S_MAX = 60             # maximum saturation (S) of a grey block: grey has (almost) no colour
GREY_SAT_CONTRAST_MIN = 45  # the screen around a grey block must be this much more saturated
# Under the light of the screen the camera can see a paper block as salmon/orange instead of white. On a bright,
# colourful part of the field (a magnet's glow, a light-green path) it is then not brighter and not greyer than
# its surroundings, but it is clearly a different colour. Red/orange things on the screen itself are much darker.
WARM_BLOCK_H_MAX = 20         # warm hue: at most this or at least 180 - this (OpenCV hue 0..180)
WARM_BLOCK_S_MIN = 60         # the block really has that warm colour
WARM_BLOCK_V_MIN = 120        # lit by the room, unlike red/orange on the screen (V ~40-60 at this exposure)
HUE_CONTRAST_MIN = 35         # hue distance to the screen around it
HUE_ROUTE_DARKER_MAX = 15     # it may be at most this much darker than its surroundings
# The grey strip as the webcam really sees it: with manual exposure and the screen light it turns
# salmon/orange (measured: H 2-9, S 110-140, V ~170). These values catch that colour; the sand path
# (H ~20) and the strongly coloured game objects (S > 230) fall outside. Click on the strip in the
# camera window to print its HSV value and adjust these numbers to your own light.
STRIP_H_MAX = 15            # hue up to this (and from 180 - STRIP_H_MAX upwards: red wraps around)
STRIP_S_MIN = 60
STRIP_S_MAX = 215           # was 175: on a bright green field (Zaterdag) paper blocks reached S 179-195; game objects stay above 230
STRIP_V_MIN = 120
# Black (dark) blocks: the durable blocks. A black block lies on the screen and is lit by the room, so it is much
# darker than the screen around it. Dark parts of the game itself (labels, the podium, the border, the magnet) glow
# blue/purple on the screen; a black block does not. Key Z switches between black blocks, white blocks and both.
BLOCK_MODES = ["zwart", "wit", "zwart + wit"]
BLOCK_MODE = 0                # 0 = only black blocks, 1 = only white/grey/strip, 2 = both (saved in camera_settings.json)
DARK_V_MAX = 48               # a pixel of a black block is at most this bright (V, 0..255); measured: block 26-28,
                              # the darkest field far from the camera 55+
DARK_OPEN_FRACTION = 0.4      # thin dark attachments to a block are removed (see dark_mask)
DARK_CONTRAST_MIN = 20        # the screen right around a black block is at least this much brighter ...
DARK_RATIO_MIN = 1.7          # ... and at least this many times as bright (far from the camera the field is darker)
DARK_SCREEN_H = (95, 165)     # hue of the dark game parts on the screen (blue/purple) ...
DARK_SCREEN_S_MIN = 70        # ... with at least this saturation ...
DARK_SCREEN_V_MIN = 40        # ... and this brightness: that is the screen glowing. A black block is darker; its hue is
                              # then just noise (it drifts from purple to red), so hue is not used for it
REFERENCE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "camera_reference.png")

# Taught block colour (Shift + click on a block in the camera window; U = forget). The colour of a block depends on
# the light (white paper turns salmon or deep red under the screen light). A taught colour is found by its hue, which
# stays the same when the light gets brighter or darker; saturation and brightness may vary a lot. Teach the block
# once more under other light (more Shift + clicks): every sample is added. Then only the shape decides: a rectangle
# of about block size whose colour stands out from the field around it.
REFERENCE_COLOR_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "camera_reference_kleur.png")
TEACH_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "block_colour.json")
TEACH_H_TOL = 8            # hue: at most this far from a sample (OpenCV hue 0..180, wraps around)
TEACH_S_DROP = 90          # saturation: at least the sample minus this (and at least TEACH_S_MIN)
TEACH_S_MIN = 50
TEACH_V_FACTOR = 0.3       # brightness: at least this share of the sample (darker light) ...
TEACH_V_MIN = 35           # ... and at least this; brighter is always fine
TEACH_RING_HUE_MIN = 18    # the field right around a block must differ this much in hue ...
TEACH_RING_SAT_MIN = 70    # ... or this much in saturation (a block of the same colour as the field is invisible)

# Contours touching the edge of the camera frame are ignored.
# Cause of the "cursor stuck in a corner": a bright window, lamp, light wall or
# overexposed table edge at the frame border also passes the white filters and
# then wins as the largest candidate. An object on the table is fully in view.
REJECT_BORDER_TOUCHING = True
BORDER_MARGIN = 4         # pixels

# Detection profiles: one profile per color, each with one or more HSV ranges
# (OpenCV HSV: H 0..180, S 0..255, V 0..255).
# Phase 1 only uses the white test object. Colored LEGO profiles must be
# calibrated under your own lighting; the values below are only a starting
# point and are therefore disabled.
PROFILES = [
    {
        "color": "white",
        "ranges": [((0, 0, BRIGHTNESS_MIN), (180, SATURATION_MAX, 255)),  # white blocks
                   ((0, 0, GREY_V_MIN), (180, GREY_S_MAX, 255)),          # grey blocks
                   ((0, STRIP_S_MIN, STRIP_V_MIN), (STRIP_H_MAX, STRIP_S_MAX, 255)),          # grey strip as seen by the webcam
                   ((180 - STRIP_H_MAX, STRIP_S_MIN, STRIP_V_MIN), (180, STRIP_S_MAX, 255))],
        "max_objects": 12,  # white blocks (walls) that may be active at the same time (largest first)
    },
    # {"color": "red",    "ranges": [((0, 120, 70), (10, 255, 255)),
    #                                ((170, 120, 70), (180, 255, 255))], "max_objects": 4},
    # {"color": "blue",   "ranges": [((100, 120, 60), (130, 255, 255))], "max_objects": 4},
    # {"color": "yellow", "ranges": [((20, 120, 120), (35, 255, 255))], "max_objects": 4},
]

# Table -> canvas calibration (preparation for phase 2).
# None = the full camera frame is the play area.
# Otherwise four corner points in camera pixels, in this order:
# top-left, top-right, bottom-right, bottom-left (as on the canvas).
# Tip: click in the camera window; the pixel coordinates are printed in the terminal.
TABLE_CORNERS = None
# TABLE_CORNERS = [(212, 95), (1080, 102), (1105, 650), (190, 640)]

# ------------------------------------------------------------
# Physical chips (fiches)
# ------------------------------------------------------------
# Red chip with a yellow segment = "redirect": the yellow segment points in the new
# walking direction. Green chip = "split": splits the flow into two branches.
# HSV ranges measured on photos of the actual chips (red H 2-8, yellow H 19-28,
# green H 69-82) with margin. Click in the camera window to print the HSV value of
# a pixel and fine-tune these ranges for your own lighting.
CHIP_DETECTION = False
# Red chip: first the whole warm chip (red, orange and yellow together) is found with
# low thresholds; then the yellow segment is the part that is clearly more yellow
# than the rest of that chip. This is relative, so it keeps working when the webcam
# makes the image darker, warmer (yellow turns orange) or less saturated.
WARM_RANGES = [((0, 0, 40), (40, 255, 255)), ((165, 0, 40), (180, 255, 255))]  # saturation: see below
# Minimum saturation of the warm chip, chosen per frame: the split (Otsu) between the
# vivid chip and duller warm surfaces such as wood, kept within these limits.
WARM_S_LIMITS = (40, 140)
RED_HUE_MAX = 16      # the red body (often orange-red under a webcam): hue at most this (OpenCV hue 0..180; 165..180 counts as just below 0)
HUE_GAP_MIN = 8       # the yellow segment must be at least this much more yellow than the body
GREEN_RANGES = [((55, 0, 40), (96, 255, 255))]  # wide: webcams shift green toward blue-green; saturation: see below
GREEN_S_LIMITS = (50, 140)  # per-frame minimum saturation of the green chip, like WARM_S_LIMITS

CHIP_MIN_RADIUS = 12       # px in the camera frame; print with --debug to tune
CHIP_MAX_RADIUS = 250      # px (a chip close to the camera is large)
CHIP_FILL_MIN = 0.60       # share of colored pixels inside the chip circle (rejects rings and outlines)
CHIP_SURROUND_MAX = 0.35   # max. share of the same color in the ring just outside the chip (rejects bars and areas)
RED_MIN_FRACTION = 0.35    # red share of the colored part of a red chip
YELLOW_FRACTION = (0.04, 0.55)  # yellow share of the colored part: present, but not the whole chip
GLARE_MAX = 0.75           # max. share of the chip hidden by glare (reflection on tape or plastic)
RED_VIVID_MIN = 0.25       # a red chip always shows at least this much truly vivid red, even with much glare
                           # (pale, light areas such as the cream tray cards do not)
HOLE_FILL_MAX = 0.50       # holes enclosed by a chip (glare, tape, printed text) are part of the chip,
                           # up to this share of its area; a thin ring (cursor ring) has a bigger hole
HULL_FILL_MIN = 0.35       # a blob bitten by glare at its edge is completed to its convex outline when it
                           # already fills this share of it
HULL_MIN_RADIUS = 20       # px; only chips this big get the glare completion (glare matters on big chips)
GLARE_BRIGHTNESS = 0.85    # glare is at least this bright relative to the chip color around it
CHIP_INSIDE_S_MIN = 60     # saturation limit used inside a found chip to split red and yellow
GLARE_S_MIN = 30           # glare on a chip keeps at least this much of its tint
GLARE_STREAK_MAX = 0.15    # a pure white glare streak is accepted up to this share of the chip
HULL_NEARLY_CONVEX = 0.90  # a blob filling this much of its convex outline is completed without further checks
CHIP_SIZE_RATIO_MIN = 0.6  # all chips are the same size: a circle much smaller than the biggest chip
                           # in view is a piece of a chip (or something else), not a chip
CHIP_SIZE_MEMORY_S = 30    # the chip size seen is remembered this long (also when no chip is in view)
CHIP_CLOSE_PX = 9          # closes gaps caused by reflections, tape and printed text
# Speed: once chips are known, detection runs on a reduced image that still gives the
# smallest known chip DETECT_RADIUS_PX pixels of radius. Without chips: full resolution.
DETECT_RADIUS_PX = 24
DETECT_SCALE_MIN = 0.35

# How many chips of each kind may be active at the same time (largest first).
CHIP_KINDS = {
    "redirect": {"color": "red", "max_objects": 4},
    "split": {"color": "green", "max_objects": 4},
}

# Stable recognition: a chip must be seen in a few consecutive frames before it
# counts, and stays active for a short while when it briefly disappears
# (hand over the chip, reflection), so it does not flicker in the game.
TRACK_CONFIRM_FRAMES = 3
TRACK_HOLD_S = 0.6           # seconds a confirmed chip survives without detection
TRACK_POS_SMOOTH_S = 0.05     # time constant of the position smoothing (seconds; lower = follows faster)
TRACK_HEADING_SMOOTH_S = 0.08 # time constant of the heading smoothing (seconds)
# Locking blocks: a block that lies still with a consistent shape for LOCK_AFTER_S seconds is "vastgezet".
# A locked block stays in the game even when a check rejects it for a moment (lamp glow, a magnet on the
# screen, a hand over it). It is only removed when the shape is totally gone: less than LOCK_KEEP_MIN of its
# rectangle still has the colour of a block, for longer than TRACK_HOLD_S.
LOCK_AFTER_S = 2.0           # seconds still and the same shape before a block is locked
LOCK_MOVE_MAX = 0.25         # moved more than this share of its short side: not still (timer restarts)
LOCK_SIZE_MAX = 0.20         # long or short side changed more than 20%: not the same shape (timer restarts)
LOCK_KEEP_MIN = 0.15         # share of the rectangle that must still look like a block to keep a locked block
LOCK_STANDOUT_MIN = 0.25     # ... and that share must be this much higher than right around it (a light field or a
                             # bright screen object that also has "block colour" does not keep a ghost alive)
LOCK_SEEN_MIN = 0.8          # only lock a block that really was detected in at least 80% of the frames while still
LOCK_V_DIFF_MAX = 45         # a locked block keeps its look: brightness (V) and saturation (S) of what is inside the
LOCK_S_DIFF_MAX = 55         # rectangle may differ at most this much from the moment it was locked
LOCK_STANDOUT_AT_LOCK = 0.5  # when locking, the block must stand out this clearly from the field around it
LOCK_MAX_UNSEEN_S = 5.0      # a locked block that is not really detected for this long is released anyway (no ghosts)
RATE_WINDOW_S = 10.0         # the label of a block in the camera window shows in how many % of the frames of the last
                             # RATE_WINDOW_S seconds it was really detected (not kept by the tracker), e.g. "#1 blok 93%"
OVERLAP_IN = 0.2             # paper blocks cannot lie inside each other: a shape that overlaps a block (more than 20% of
                             # the short side into it) is the same block seen again (another colour profile, another
                             # angle, a glare edge), not a new block. Blocks lying against each other are fine.

WINDOW_CAMERA = "People Manager - Camera"
WINDOW_MASK = "Detection Mask"


# ============================================================
# Camera capture in a dedicated thread
# ============================================================
class CameraReader:
    """Opens and reads the camera in one fixed thread.

    This keeps the asyncio loop free for the WebSocket, and processing always
    uses the newest frame (older frames are skipped, which avoids lag).
    """

    def __init__(self, index, width, height):
        self.index, self.width, self.height = index, width, height
        self._cond = threading.Condition()
        self._frame = None
        self._seq = 0
        self._stop = threading.Event()
        self._ready = threading.Event()
        self.error = None
        self.backend = None
        self.size = None
        self.api = ""             # OpenCV backend name (DSHOW, MSMF, V4L2, ...)
        self.controls = {}        # exposure/gain as reported back by the webcam
        self.report = None        # message about the last control change, printed by the main loop
        self._pending = {}
        self._ctl_lock = threading.Lock()
        self._thread = threading.Thread(target=self._run, name="camera", daemon=True)

    def start(self, timeout=10.0):
        self._thread.start()
        if not self._ready.wait(timeout):
            self.error = "Camera reageert niet binnen {:.0f} s.".format(timeout)
        return self.error is None

    def _open(self):
        attempts = []
        if sys.platform.startswith("win"):
            attempts.append(("DirectShow", cv2.CAP_DSHOW))
        attempts.append(("standaard", cv2.CAP_ANY))
        for name, api in attempts:
            cap = cv2.VideoCapture(self.index, api)
            if cap.isOpened():
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)
                ok, frame = cap.read()
                if ok and frame is not None:
                    self.backend = name
                    self.size = (frame.shape[1], frame.shape[0])
                    try:
                        self.api = cap.getBackendName()
                    except Exception:
                        self.api = name
                    return cap, frame
            cap.release()
        return None, None

    def _run(self):
        cap, frame = self._open()
        if cap is None:
            self.error = (
                f"Camera {self.index} niet gevonden of in gebruik.\n"
                "  - Sluit apps die de camera gebruiken (Teams, Zoom, Camera-app, browsertab).\n"
                "  - Probeer een andere index: --camera 1\n"
                "  - Controleer Windows-instellingen > Privacy > Camera."
            )
            self._ready.set()
            return
        self._apply_controls(cap)  # initial exposure settings, before the first published frame
        self._publish(frame)
        self._ready.set()

        failures = 0
        try:
            while not self._stop.is_set():
                self._apply_controls(cap)
                ok, frame = cap.read()
                if not ok or frame is None:
                    failures += 1
                    if failures >= 50:  # ~a few seconds without an image
                        self.error = "Camerabeeld weggevallen (camera losgekoppeld?)."
                        break
                    time.sleep(0.05)
                    continue
                failures = 0
                self._publish(frame)
        finally:
            cap.release()
            with self._cond:
                self._cond.notify_all()

    # ---- Exposure / gain (applied in the camera thread: drivers expect that) ----
    def request(self, **changes):
        """Queue control changes: auto (bool), exposure (number), gain (number), dialog (True)."""
        with self._ctl_lock:
            self._pending.update(changes)

    def _exposure_value(self, e):
        # The configured value is the Windows log2 scale. V4L2 (Linux) uses units of 100 µs.
        if self.api == "V4L2" and e <= 0:
            return max(1, round(2.0 ** e * 10000))
        return e

    def _apply_controls(self, cap):
        with self._ctl_lock:
            p, self._pending = self._pending, {}
        if not p:
            return
        try:
            self._set_controls(cap, p)
        except Exception as e:  # a driver that misbehaves must never stop the camera
            print(f"Let op: belichting instellen mislukt ({e}).")

    def _set_controls(self, cap, p):
        res = dict(self.controls.get("accepted", {}))
        if "auto" in p:
            want_auto = bool(p["auto"])
            # 0.25 = manual and 0.75 = auto is how OpenCV passes the mode to most drivers;
            # 1/3 are the V4L2 values. Not every webcam supports switching.
            vals = (0.75, 3) if want_auto else (0.25, 1)
            res["auto"] = any(cap.set(cv2.CAP_PROP_AUTO_EXPOSURE, v) for v in vals)
            self.controls["auto"] = want_auto
        if "exposure" in p and not self.controls.get("auto", False):
            res["exposure"] = cap.set(cv2.CAP_PROP_EXPOSURE, self._exposure_value(p["exposure"]))
            self.controls["exposure_set"] = p["exposure"]
        if p.get("gain") is not None:
            res["gain"] = cap.set(cv2.CAP_PROP_GAIN, p["gain"])
        if p.get("dialog"):
            res["dialog"] = cap.set(cv2.CAP_PROP_SETTINGS, 1)  # driver settings window (DirectShow on Windows)
        self.controls["accepted"] = res
        self.controls["exposure"] = cap.get(cv2.CAP_PROP_EXPOSURE)
        self.controls["gain"] = cap.get(cv2.CAP_PROP_GAIN)
        if "exposure" in p and not self.controls.get("auto", False):
            want = self._exposure_value(p["exposure"])
            got = self.controls["exposure"]
            if res.get("exposure") is False:
                self.report = f"webcam WEIGERT belichting {p['exposure']:g} (druk S voor het instellingenvenster van de webcam)"
            elif got not in (0, -1) and abs(got - want) > 0.5:
                self.report = f"webcam meldt belichting {got:g} in plaats van {want:g}: de driver past de waarde niet (volledig) toe"
            else:
                self.report = f"webcam meldt belichting {got:g}"

    def _publish(self, frame):
        with self._cond:
            self._frame = frame
            self._seq += 1
            self._cond.notify_all()

    def wait_frame(self, last_seq, timeout=1.0):
        """Blocks until a frame newer than last_seq is available."""
        with self._cond:
            self._cond.wait_for(
                lambda: self._seq != last_seq or self.error or self._stop.is_set(),
                timeout,
            )
            return self._seq, self._frame

    @property
    def alive(self):
        return self._thread.is_alive() and self.error is None

    def stop(self):
        self._stop.set()
        with self._cond:
            self._cond.notify_all()
        self._thread.join(timeout=2.0)


# ============================================================
# Detection (original white detection, extended to profiles)
# ============================================================
KERNEL_OPEN = np.ones((3, 3), np.uint8)
KERNEL_CLOSE = np.ones((5, 5), np.uint8)


def profile_mask(hsv, profile):
    mask = None
    for lower, upper in profile["ranges"]:
        m = cv2.inRange(hsv, np.array(lower, np.uint8), np.array(upper, np.uint8))
        mask = m if mask is None else cv2.bitwise_or(mask, m)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, KERNEL_OPEN)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, KERNEL_CLOSE)
    return mask


def _split_strips(contour):
    """Touching or crossing blocks (an L, T or cross) form one white blob that is not a
    rectangle. Split it into straight strips: for every main direction of its outline, an
    opening with a line longer than the strip thickness keeps only the strips that run in
    that direction (the other strips are too short across). Returns the contours of the parts."""
    x, y, w, h = cv2.boundingRect(contour)
    p = 2
    roi = np.zeros((h + 2 * p, w + 2 * p), np.uint8)
    cv2.drawContours(roi, [contour - (x - p, y - p)], -1, 255, -1)
    dt = cv2.distanceTransform(roi, cv2.DIST_L2, 3)
    thick = 2.0 * float(np.percentile(dt[roi > 0], 90))  # about the strip thickness
    k_len = int(max(9, 2 * thick)) | 1
    # main directions: long edges of the simplified outline, weighted by length (mod 180 degrees)
    poly = cv2.approxPolyDP(contour, 0.01 * cv2.arcLength(contour, True), True).reshape(-1, 2).astype(float)
    hist = np.zeros(36)
    for a, b in zip(poly, np.roll(poly, -1, axis=0)):
        L = float(np.hypot(*(b - a)))
        if L >= thick:
            hist[int(np.degrees(np.arctan2(b[1] - a[1], b[0] - a[0])) % 180 // 5) % 36] += L
    angles = []
    while len(angles) < 4 and hist.max() > 0.1 * hist.sum() > 0:
        i = int(hist.argmax())
        angles.append(i * 5 + 2.5)
        for d in range(-3, 4):  # suppress +-15 degrees around this direction
            hist[(i + d) % 36] = 0
    parts = []
    c = k_len // 2
    for th in angles:
        kern = np.zeros((k_len, k_len), np.uint8)
        dx, dy = np.cos(np.radians(th)) * c, np.sin(np.radians(th)) * c
        cv2.line(kern, (int(round(c - dx)), int(round(c - dy))), (int(round(c + dx)), int(round(c + dy))), 1, 1)
        opened = cv2.morphologyEx(roi, cv2.MORPH_OPEN, kern)
        cs, _ = cv2.findContours(opened, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        parts += [cc + (x - p, y - p) for cc in cs]
    return parts


def find_candidates(mask, rejected=None, context=None):
    """Same contour filters as the original detect_case(),
    plus a check against the frame border."""
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    mask_h, mask_w = mask.shape[:2]
    candidates = []
    todo = [(c, True) for c in contours]  # (contour, may still be split into strips)
    while todo:
        contour, splittable = todo.pop()
        area = cv2.contourArea(contour)
        if not MIN_AREA <= area <= MAX_AREA * (4 if splittable else 1):
            continue
        x, y, w, h = cv2.boundingRect(contour)
        if w == 0 or h == 0:
            continue
        hull_area = cv2.contourArea(cv2.convexHull(contour))
        if hull_area == 0:
            continue
        solidity = area / hull_area
        rect = cv2.minAreaRect(contour)
        pts = cv2.boxPoints(rect)
        e0, e1 = pts[1] - pts[0], pts[2] - pts[1]
        l0, l1 = float(np.hypot(*e0)), float(np.hypot(*e1))
        long_side, short_side = max(l0, l1), max(1.0, min(l0, l1))
        long_vec = e0 if l0 >= l1 else e1
        not_rect = solidity < SOLIDITY_MIN or area / (long_side * short_side) < BLOCK_RECT_MIN
        if splittable and (not_rect or area > MAX_AREA) and area >= 2 * MIN_AREA:
            todo += [(part, False) for part in _split_strips(contour)]  # several blocks that touch
            continue
        if area > MAX_AREA:
            continue
        if long_side / short_side > BLOCK_ASPECT_MAX or solidity < SOLIDITY_MIN:
            continue
        if area / (long_side * short_side) < BLOCK_RECT_MIN:
            if rejected is not None:
                rejected.append({"box": (int(x), int(y), int(w), int(h)), "reason": "wit: geen rechthoek"})
            continue
        if REJECT_BORDER_TOUCHING and (
            x <= BORDER_MARGIN or y <= BORDER_MARGIN
            or x + w >= mask_w - BORDER_MARGIN or y + h >= mask_h - BORDER_MARGIN
        ):
            if rejected is not None:
                rejected.append({"box": (int(x), int(y), int(w), int(h)), "reason": "raakt rand"})
            continue

        # Centroid: more accurate than the bounding-box center
        # once a block lies at an angle.
        mom = cv2.moments(contour)
        if mom["m00"]:
            cx, cy = mom["m10"] / mom["m00"], mom["m01"] / mom["m00"]
        else:
            cx, cy = x + w / 2.0, y + h / 2.0

        if context is not None:
            why = _block_context_check(contour, (x, y, w, h), context)
            if why:
                if rejected is not None:
                    rejected.append({"box": (int(x), int(y), int(w), int(h)), "reason": f"wit: {why}"})
                continue

        # Orientation of the long side (0..180 degrees; a rectangle has no front or back).
        theta = float(np.degrees(np.arctan2(long_vec[1], long_vec[0])) % 180.0)
        rcx, rcy = rect[0]

        candidates.append({
            "box": (int(x), int(y), int(w), int(h)),
            "area": area,
            "center": (cx, cy),
            "angle": theta,
            "rect": (float(rcx), float(rcy), long_side, short_side, theta),
            "contour": contour,
        })
    return candidates


def _block_context_check(contour, box, ctx):
    """Why a white candidate is not a paper block, or None. Paper lies on the screen and
    is lit by the room: it is clearly brighter than the screen around it, not burnt out
    like a reflection, and it was not there in the reference image of the empty field."""
    x, y, w, h = box
    H_, W_ = ctx["v"].shape[:2]
    pad = max(6, int(0.25 * min(w, h)))
    x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(W_, x + w + pad), min(H_, y + h + pad)
    inside = np.zeros((y1 - y0, x1 - x0), np.uint8)
    cv2.drawContours(inside, [contour - (x0, y0)], -1, 255, -1)
    grown = cv2.dilate(inside, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * pad + 1, 2 * pad + 1)))
    ring = (grown > 0) & (inside == 0)
    ins = inside > 0
    if not ins.any():
        return "leeg"
    v = ctx["v"][y0:y1, x0:x1]
    if ring.any():
        contrast = float(np.median(v[ins])) - float(np.median(v[ring]))
        if contrast < BLOCK_CONTRAST_MIN:
            # not brighter: a grey block may still stand out by having (almost) no colour on a colourful screen
            s = ctx["s"][y0:y1, x0:x1]
            s_in = float(np.median(s[ins]))
            s_contrast = float(np.median(s[ring])) - s_in
            grey = s_in <= GREY_S_MAX and s_contrast >= GREY_SAT_CONTRAST_MIN
            # or: a warm-coloured (salmon/orange) block on a cool-coloured screen
            h = ctx["h"][y0:y1, x0:x1].astype(np.int16)
            h_in = float(np.median(h[ins]))
            ring_col = ring & (s >= WARM_BLOCK_S_MIN)
            h_ring = float(np.median(h[ring_col])) if ring_col.any() else h_in
            h_diff = abs(h_in - h_ring)
            h_diff = min(h_diff, 180 - h_diff)
            warm = (h_in <= WARM_BLOCK_H_MAX or h_in >= 180 - WARM_BLOCK_H_MAX) and s_in >= WARM_BLOCK_S_MIN \
                and float(np.median(v[ins])) >= WARM_BLOCK_V_MIN
            other_colour = warm and h_diff >= HUE_CONTRAST_MIN and contrast >= -HUE_ROUTE_DARKER_MAX
            if not (grey or other_colour):
                return f"niet lichter, grijzer of anders gekleurd dan omgeving ({contrast:.0f}, {s_contrast:.0f}, kleur {h_diff:.0f})"
    # A lamp reflection is a large bright area in a glow that fades towards its edge. Paper and the (metal) strip are
    # lit fairly evenly; the strip may have a shiny spot, but that is a small part of it.
    vin = v[ins].astype(np.int16)
    spread = float(np.median(vin)) - float(np.percentile(vin, 10))
    bright = float(np.mean(vin >= float(np.percentile(vin, 99)) - 12))
    if spread > GLOW_SPREAD_MAX and bright >= GLOW_BRIGHT_MIN:
        return f"gloed van een lamp (ongelijk belicht {spread:.0f}, fel {bright:.0%})"
    clipped = float(np.mean(ctx["clipped"][y0:y1, x0:x1][ins]))
    if clipped > BLOCK_CLIPPED_MAX:
        return f"reflectie ({clipped:.0%} overbelicht)"
    if ring.any():
        halo = float(np.mean(ctx["clipped"][y0:y1, x0:x1][ring]))
        if halo > HALO_CLIPPED_MAX:
            return f"gloed van een reflectie ({halo:.0%} overbelicht eromheen)"
    ref = ctx.get("ref")
    if ref is not None:
        diff = float(np.mean(np.abs(ctx["v_sensor"][y0:y1, x0:x1][ins].astype(np.int16) - ref[y0:y1, x0:x1][ins].astype(np.int16))))
        if diff < REFERENCE_DIFF_MIN:
            return f"hoort bij het lege speelveld ({diff:.0f})"
    return None


taught = {"samples": []}  # [h, s, v] of clicked block pixels
ref_color = {"hsv": None}  # colour reference of the empty field (key B): coloured blocks are compared on colour


def load_taught():
    try:
        with open(TEACH_FILE, encoding="utf-8") as f:
            data = json.load(f)
        taught["samples"] = [[int(v) for v in smp[:3]] for smp in data.get("samples", []) if len(smp) >= 3]
        if taught["samples"]:
            print(f"Aangeleerde blokkleur geladen ({len(taught['samples'])} monster(s), {os.path.basename(TEACH_FILE)}).")
    except FileNotFoundError:
        print("Nog geen aangeleerde blokkleur. Leg een blok neer en Shift + klik erop in het cameravenster.")
    except (OSError, ValueError, TypeError) as e:
        print(f"Let op: {os.path.basename(TEACH_FILE)} niet leesbaar ({e}).")


def save_taught():
    try:
        with open(TEACH_FILE, "w", encoding="utf-8") as f:
            json.dump({"samples": taught["samples"]}, f)
    except OSError as e:
        print(f"Kon {os.path.basename(TEACH_FILE)} niet opslaan: {e}")


def teach_at(hsv, x, y):
    """Add the colour of the block under (x, y) (median of a small patch) as a taught block colour."""
    h_img, w_img = hsv.shape[:2]
    x0, x1, y0, y1 = max(0, x - 5), min(w_img, x + 6), max(0, y - 5), min(h_img, y + 6)
    patch = hsv[y0:y1, x0:x1].reshape(-1, 3).astype(np.int32)
    if patch.size == 0:
        return
    # median hue around the circle (red sits around 0 and 180)
    a = np.radians(patch[:, 0] * 2.0)
    h = int(round(np.degrees(np.arctan2(np.sin(a).mean(), np.cos(a).mean())) / 2.0)) % 180
    s, v = int(np.median(patch[:, 1])), int(np.median(patch[:, 2]))
    if s < 25:
        print(f"Blokkleur NIET aangeleerd: daar is (bijna) geen kleur (HSV {h}, {s}, {v}). Wit/grijs papier wordt al zonder aanleren herkend.")
        return
    taught["samples"].append([h, s, v])
    save_taught()
    print(f"Blokkleur aangeleerd: HSV ({h}, {s}, {v}) - {len(taught['samples'])} monster(s). U = vergeten.")


def taught_mask(hsv):
    mask = None
    for h, s, v in taught["samples"]:
        s_lo, v_lo = max(TEACH_S_MIN, s - TEACH_S_DROP), max(TEACH_V_MIN, int(v * TEACH_V_FACTOR))
        lo, hi = h - TEACH_H_TOL, h + TEACH_H_TOL
        spans = [(max(0, lo), min(179, hi))]
        if lo < 0:
            spans.append((180 + lo, 179))
        if hi > 179:
            spans.append((0, hi - 180))
        for a, b in spans:
            m = cv2.inRange(hsv, np.array((a, s_lo, v_lo), np.uint8), np.array((b, 255, 255), np.uint8))
            mask = m if mask is None else cv2.bitwise_or(mask, m)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, KERNEL_OPEN)
    return cv2.morphologyEx(mask, cv2.MORPH_CLOSE, KERNEL_CLOSE)


def _taught_context_check(contour, box, hsv, ref=None, v_sensor=None):
    """Why a shape in the taught colour is not a block, or None: the field right around it must clearly have another
    colour (hue or saturation); with a reference image it must not belong to the empty field."""
    x, y, w, h = box
    H_, W_ = hsv.shape[:2]
    pad = max(6, int(0.25 * min(w, h)))
    x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(W_, x + w + pad), min(H_, y + h + pad)
    inside = np.zeros((y1 - y0, x1 - x0), np.uint8)
    cv2.drawContours(inside, [contour - (x0, y0)], -1, 255, -1)
    grown = cv2.dilate(inside, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * pad + 1, 2 * pad + 1)))
    ring, ins = (grown > 0) & (inside == 0), inside > 0
    if not ins.any() or not ring.any():
        return "leeg"
    hh, ss = hsv[y0:y1, x0:x1, 0].astype(np.float64), hsv[y0:y1, x0:x1, 1].astype(np.float64)
    def hue_mean(sel):
        a = np.radians(hh[sel] * 2.0)
        return np.degrees(np.arctan2(np.sin(a).mean(), np.cos(a).mean())) / 2.0
    dh = abs(hue_mean(ins) - hue_mean(ring)) % 180
    dh = min(dh, 180 - dh)
    ds = abs(float(np.median(ss[ins])) - float(np.median(ss[ring])))
    if dh < TEACH_RING_HUE_MIN and ds < TEACH_RING_SAT_MIN:
        return f"zelfde kleur als omgeving (kleur {dh:.0f}, verzadiging {ds:.0f})"
    # Empty field (key B): compared on COLOUR, not brightness. A coloured block can be just as bright as the field
    # under it, but it has another colour. Only a shape that already had this colour on the empty field is the field.
    rc = ref_color["hsv"]
    if rc is not None and rc.shape == hsv.shape:
        rh, rs = rc[y0:y1, x0:x1, 0].astype(np.float64), rc[y0:y1, x0:x1, 1].astype(np.float64)
        a, b = np.radians(hh[ins] * 2.0), np.radians(rh[ins] * 2.0)
        dref = abs(np.degrees(np.arctan2(np.sin(a).mean(), np.cos(a).mean())) / 2.0
                   - np.degrees(np.arctan2(np.sin(b).mean(), np.cos(b).mean())) / 2.0) % 180
        dref = min(dref, 180 - dref)
        dsr = abs(float(np.median(ss[ins])) - float(np.median(rs[ins])))
        if dref < TEACH_RING_HUE_MIN and dsr < TEACH_RING_SAT_MIN:
            return f"had deze kleur al op het lege speelveld (kleur {dref:.0f})"
    return None


def dark_mask(hsv):
    """Pixels dark enough for a black block, without the blue/purple dark parts of the game."""
    mask = cv2.inRange(hsv, np.array((0, 0, 0), np.uint8), np.array((180, 255, DARK_V_MAX), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, KERNEL_OPEN)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, KERNEL_CLOSE)
    # A black block can touch other dark things (the dark edge of a game object, a shadow): then the dark shape is
    # the block plus a thin attachment. Open every dark shape with a round kernel of 40% of its own thickness: thin
    # attachments disappear, the block itself keeps its shape (only its corners get slightly rounded).
    out = np.zeros_like(mask)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for c in contours:
        if cv2.contourArea(c) < MIN_AREA:
            continue
        x, y, w, h = cv2.boundingRect(c)
        p = 2
        roi = np.zeros((h + 2 * p, w + 2 * p), np.uint8)
        cv2.drawContours(roi, [c - (x - p, y - p)], -1, 255, -1)
        dt = cv2.distanceTransform(roi, cv2.DIST_L2, 3)
        thick = 2.0 * float(np.percentile(dt[roi > 0], 90))
        k = max(7, int(DARK_OPEN_FRACTION * thick)) | 1
        roi = cv2.morphologyEx(roi, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        H_, W_ = out.shape
        y0, x0 = y - p, x - p
        sy0, sx0 = max(0, -y0), max(0, -x0)
        sy1, sx1 = min(roi.shape[0], H_ - y0), min(roi.shape[1], W_ - x0)
        out[y0 + sy0:y0 + sy1, x0 + sx0:x0 + sx1] |= roi[sy0:sy1, sx0:sx1]
    return out


def _dark_context_check(contour, box, hsv, ref=None, v_sensor=None):
    """Why a dark shape is not a black block, or None: the screen right around it must be clearly brighter, it must
    not be a dark blue/purple part of the game, and with a reference image (key B) it must not belong to the empty field."""
    x, y, w, h = box
    H_, W_ = hsv.shape[:2]
    pad = max(6, int(0.25 * min(w, h)))
    x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(W_, x + w + pad), min(H_, y + h + pad)
    inside = np.zeros((y1 - y0, x1 - x0), np.uint8)
    cv2.drawContours(inside, [contour - (x0, y0)], -1, 255, -1)
    grown = cv2.dilate(inside, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * pad + 1, 2 * pad + 1)))
    ring, ins = (grown > 0) & (inside == 0), inside > 0
    if not ins.any() or not ring.any():
        return "leeg"
    hh, ss, vv = (hsv[y0:y1, x0:x1, k] for k in range(3))
    v_ring, v_in = float(np.median(vv[ring])), float(np.median(vv[ins]))
    if v_ring - v_in < DARK_CONTRAST_MIN or v_ring < DARK_RATIO_MIN * max(v_in, 1.0):
        return f"niet donker genoeg t.o.v. omgeving ({v_in:.0f} tegen {v_ring:.0f})"
    h_in, s_in = float(np.median(hh[ins])), float(np.median(ss[ins]))
    if DARK_SCREEN_H[0] <= h_in <= DARK_SCREEN_H[1] and s_in >= DARK_SCREEN_S_MIN and v_in >= DARK_SCREEN_V_MIN:
        return "donker deel van de game (blauw/paars)"
    # No check against the reference image (key B): a reference taken with a block on the field, or with another
    # screen, would hide a real black block. The contrast and colour checks above are enough for black blocks.
    return None


def detect_objects(frame, rejected=None, sensor=None, reference=None, area=None):
    """Returns (objects, combined mask), largest first per profile. `sensor` (the unprocessed
    camera image) and `reference` (V channel of the empty field) make the white-block checks
    stricter: contrast with the surroundings, no reflections, not part of the empty field.
    `area` (optional): 255 where blocks may be found (the playing field), 0 elsewhere."""
    clip = (lambda m: cv2.bitwise_and(m, area)) if area is not None else (lambda m: m)
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    context = None
    if sensor is not None:
        context = {"v": hsv[..., 2], "s": hsv[..., 1], "h": hsv[..., 0], "clipped": sensor.max(axis=2) >= CLIP_LEVEL,
                   "v_sensor": cv2.cvtColor(sensor, cv2.COLOR_BGR2HSV)[..., 2],
                   "ref": reference if reference is not None and reference.shape == sensor.shape[:2] else None}
    combined = None
    objects = []
    if BLOCK_MODE in (0, 2):
        mask_d = clip(dark_mask(hsv))
        combined = mask_d
        ref = context["ref"] if context is not None else None
        v_s = context["v_sensor"] if context is not None else None
        cands = []
        for c in find_candidates(mask_d, None, None):
            why = _dark_context_check(c["contour"], c["box"], hsv, ref, v_s)
            if why:
                if rejected is not None:
                    rejected.append({"box": c["box"], "reason": f"zwart: {why}"})
                continue
            c["color"] = "white"  # the game treats every block the same
            cands.append(c)
        kept = []  # one block, one detection: a dark shape split into overlapping parts keeps only its largest part
        for c in sorted(cands, key=lambda c: c["area"], reverse=True):
            if not any(rects_overlap(c["rect"], k["rect"]) for k in kept):
                kept.append(c)
        objects += kept[:PROFILES[0].get("max_objects", 12)]
    for profile in (PROFILES if BLOCK_MODE in (1, 2) else []):
        mask = clip(profile_mask(hsv, profile))
        combined = mask if combined is None else cv2.bitwise_or(combined, mask)
        found = sorted(find_candidates(mask, rejected, context), key=lambda c: c["area"], reverse=True)
        for c in found[: profile.get("max_objects", 1)]:
            c["color"] = profile["color"]
            objects.append(c)
    if taught["samples"] and BLOCK_MODE in (1, 2):
        # taught block colour: found on the unprocessed camera image (its hue does not depend on the brightness step)
        hsv_t = cv2.cvtColor(sensor, cv2.COLOR_BGR2HSV) if sensor is not None else hsv
        mask_t = clip(taught_mask(hsv_t))
        combined = cv2.bitwise_or(combined, mask_t) if combined is not None else mask_t
        ref = context["ref"] if context is not None else None
        v_s = hsv_t[..., 2]
        cands = []
        for c in find_candidates(mask_t, rejected, None):
            why = _taught_context_check(c["contour"], c["box"], hsv_t, ref, v_s)
            if why:
                if rejected is not None:
                    rejected.append({"box": c["box"], "reason": f"kleur: {why}"})
                continue
            c["color"] = "white"  # the game treats every block the same
            cands.append(c)
        objects += sorted(cands, key=lambda c: c["area"], reverse=True)[:PROFILES[0].get("max_objects", 12)]
    return objects, combined


# ============================================================
# Chip detection (red chip with yellow direction segment, green chip)
# ============================================================
_scale = {"k": 1.0}  # processing scale of the current detect_chips call (pixel sizes scale with it)


def _px(v):
    return v * _scale["k"]


def _kernel_px(v):
    return max(3, int(round(v * _scale["k"])) | 1)  # odd kernel size, at least 3


def ranges_mask(hsv, ranges):
    mask = None
    for lower, upper in ranges:
        m = cv2.inRange(hsv, np.array(lower, np.uint8), np.array(upper, np.uint8))
        mask = m if mask is None else cv2.bitwise_or(mask, m)
    return mask


def _glare_like(pixels_v, pixels_tint, blob_v):
    """Glare on a chip is light and keeps a tint of the chip's own color (pink-white on
    the red chip). Dark wood grain or the bluish-grey game floor do not qualify."""
    return pixels_tint >= 0.5 and pixels_v >= GLARE_BRIGHTNESS * blob_v


def _fill_holes(mask, tint, vch):
    """Fill holes that are completely enclosed by a blob, look like glare (see _glare_like)
    and are not larger than HOLE_FILL_MAX of the blob. Returns (filled mask, filled holes)."""
    inv = cv2.bitwise_not(mask)
    h, w = mask.shape
    ff = inv.copy()
    cv2.floodFill(ff, np.zeros((h + 2, w + 2), np.uint8), (0, 0), 0)  # remove the outside; what remains are holes
    holes_all = ff
    if not cv2.countNonZero(holes_all):
        return mask, np.zeros_like(mask)
    n_h, lab_h = cv2.connectedComponents(holes_all)
    whole = cv2.bitwise_or(mask, holes_all)
    n_b, lab_b = cv2.connectedComponents(whole)
    lh, lb = lab_h.ravel(), lab_b.ravel()
    v = vch.ravel()
    ih = np.flatnonzero(lh)                  # hole pixels only (fast: few pixels)
    im = np.flatnonzero(mask.ravel())        # chip-colored pixels only
    hole_px = np.bincount(lh[ih], minlength=n_h)
    hole_v = np.bincount(lh[ih], weights=v[ih], minlength=n_h) / np.maximum(hole_px, 1)
    hole_t = np.bincount(lh[ih], weights=(tint.ravel()[ih] > 0), minlength=n_h) / np.maximum(hole_px, 1) if tint is not None else None
    blob_px = np.bincount(lb[im], minlength=n_b)
    blob_v = np.bincount(lb[im], weights=v[im], minlength=n_b) / np.maximum(blob_px, 1)
    whole_px = blob_px + np.bincount(lb[ih], minlength=n_b)
    parent = np.zeros(n_h, np.int64)
    parent[lh[ih]] = lb[ih]  # every hole lies inside exactly one blob of `whole`
    keep = hole_px <= HOLE_FILL_MAX * whole_px[parent]
    if tint is not None:  # only glare-like holes (red chip: dark wood grain must not be filled)
        keep &= (hole_t >= 0.5) & (hole_v >= GLARE_BRIGHTNESS * blob_v[parent])
    keep[0] = False
    holes = (keep[lab_h] & (lab_h > 0)).astype(np.uint8) * 255
    return cv2.bitwise_or(mask, holes), holes


def _hull_filled(mask, tint, vch):
    """Blobs completed to their convex outline when they already fill HULL_FILL_MIN of it
    and the missing part looks like glare: a chip with a glare streak running to its
    edge becomes whole again; a thin ring, an L-shape or a cone next to a stripe do not."""
    out = np.zeros_like(mask)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for c in contours:
        area = cv2.contourArea(c)
        if area < np.pi * _px(HULL_MIN_RADIUS) ** 2:
            continue
        hull = cv2.convexHull(c)
        fill_ratio = area / max(1.0, cv2.contourArea(hull))
        if fill_ratio < HULL_FILL_MIN:
            continue
        if fill_ratio >= HULL_NEARLY_CONVEX:
            cv2.drawContours(out, [hull], -1, 255, -1)  # nearly its own outline already: just close notches and streaks
            continue
        x, y, w, h = cv2.boundingRect(hull)
        hm = np.zeros((h, w), np.uint8)
        cv2.drawContours(hm, [hull - (x, y)], -1, 255, -1)
        blob = mask[y:y + h, x:x + w] > 0
        gap = (hm > 0) & ~blob
        if gap.any():
            vv = vch[y:y + h, x:x + w]
            gap_v, blob_v = float(vv[gap].mean()), float(vv[blob].mean())
            small_white = gap.sum() <= GLARE_STREAK_MAX * (hm > 0).sum() and gap_v >= GLARE_BRIGHTNESS * blob_v
            if not small_white and not _glare_like(gap_v, float((tint[y:y + h, x:x + w][gap] > 0).mean()), blob_v):
                continue
        cv2.drawContours(out, [hull], -1, 255, -1)
    return out


def _candidates(mask, raw, holes, rejected, label, tint, vch):
    """Chip circles from the mask itself and, for chips bitten by glare, from the
    hull-filled mask; duplicates of the same chip are merged (the direct one wins)."""
    found = circle_candidates(mask, cv2.bitwise_or(raw, holes), rejected, label)
    hulled = _hull_filled(mask, tint, vch)
    extra = circle_candidates(hulled, cv2.bitwise_or(cv2.bitwise_or(raw, holes), cv2.bitwise_and(hulled, cv2.bitwise_not(mask))), None, label)
    for e in extra:
        if all(np.hypot(e["center"][0] - f["center"][0], e["center"][1] - f["center"][1]) > 0.25 * max(e["r"], f["r"]) or
               abs(e["r"] - f["r"]) > 0.25 * max(e["r"], f["r"]) for f in found):
            e["hull"] = True
            found.append(e)  # overlapping candidates are resolved after validation (_largest_first)
    return found


def _largest_first(chips):
    """Of overlapping valid chips keep the largest: a small circle inside a big chip
    (part of its rim next to glare) is not a chip of its own. Chips much smaller than the
    biggest one are dropped as well (all physical chips have the same size)."""
    if chips:
        biggest = max(c["r"] for c in chips)
        chips = [c for c in chips if c["r"] >= CHIP_SIZE_RATIO_MIN * biggest]
    kept = []
    for c in sorted(chips, key=lambda c: c["r"], reverse=True):
        if all(np.hypot(c["center"][0] - k["center"][0], c["center"][1] - k["center"][1]) > 0.9 * k["r"] for k in kept):
            kept.append(c)
    return kept


def _clean(mask, close_px):
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, KERNEL_OPEN)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close_px, close_px))
    return cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k)


def circle_candidates(mask, colored, rejected=None, label=""):
    """Round chips in `mask` (cleaned) via the largest inscribed circle.

    A chip often touches other things of the same color: a person in a red shirt
    walking past, a digital red triangle, the yellow segment sticking out. The
    outline of such a merged blob is not round, but the largest circle that fits
    inside it is still the chip. A candidate counts as a chip when that circle is
    well filled with color (`colored` = raw mask) and the ring just outside it is
    mostly empty, so bars, banners and large areas are rejected."""
    dt = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
    h_img, w_img = mask.shape[:2]
    found = []
    for _ in range(12):
        _, r, _, (px, py) = cv2.minMaxLoc(dt)
        if r < _px(CHIP_MIN_RADIUS):
            break
        # refine the center: centroid of the top of the distance transform
        x0, x1, y0, y1 = max(0, int(px - r)), min(w_img, int(px + r + 1)), max(0, int(py - r)), min(h_img, int(py + r + 1))
        win = dt[y0:y1, x0:x1]
        ys, xs = np.nonzero(win >= r * 0.9)
        cx, cy = x0 + xs.mean(), y0 + ys.mean()
        cv2.circle(dt, (int(px), int(py)), int(r * 2.2), 0, -1)  # suppress this peak, look for the next one
        box = (int(cx - r), int(cy - r), int(2 * r), int(2 * r))
        # evaluate only a small window around the candidate (fast)
        R = int(1.7 * r) + 2
        wx0, wx1, wy0, wy1 = max(0, int(cx) - R), min(w_img, int(cx) + R + 1), max(0, int(cy) - R), min(h_img, int(cy) + R + 1)
        yy, xx = np.ogrid[wy0:wy1, wx0:wx1]
        d2 = (xx - cx) ** 2 + (yy - cy) ** 2
        disc = d2 <= r * r
        ring = (d2 >= (1.3 * r) ** 2) & (d2 <= (1.7 * r) ** 2)
        fill = np.count_nonzero(colored[wy0:wy1, wx0:wx1][disc]) / max(1, np.count_nonzero(disc))
        # Only solid areas count around the chip, not loose specks (noise, small game graphics).
        solid = cv2.morphologyEx(mask[wy0:wy1, wx0:wx1], cv2.MORPH_OPEN,
                                 cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(3, int(r / 4) | 1),) * 2))
        around = np.count_nonzero(solid[ring]) / max(1, np.count_nonzero(ring))
        reason = None
        if r > _px(CHIP_MAX_RADIUS):
            reason = "te groot"
        elif fill < CHIP_FILL_MIN:
            reason = "niet gevuld"
        elif around > CHIP_SURROUND_MAX:
            reason = "niet rond (deel van groter vlak)"
        elif REJECT_BORDER_TOUCHING and (cx - r <= _px(BORDER_MARGIN) or cy - r <= _px(BORDER_MARGIN) or
                                         cx + r >= w_img - _px(BORDER_MARGIN) or cy + r >= h_img - _px(BORDER_MARGIN)):
            reason = "raakt rand"
        if reason:
            if rejected is not None:
                rejected.append({"box": box, "reason": f"{label}{reason}"})
            continue
        found.append({"center": (float(cx), float(cy)), "r": float(r), "area": float(np.pi * r * r), "box": box})
    return found


def _refine_local(b, hsv, warm_hue, s_min):
    """Re-determine center and radius of a red-chip candidate with a saturation split
    made only around the candidate: wood or other warm surfaces right next to the chip
    are duller than the chip itself and should not shift its center."""
    h_img, w_img = hsv.shape[:2]
    cx, cy, r = b["center"][0], b["center"][1], b["r"]
    R = int(r * 1.8) + 3
    x0, x1, y0, y1 = max(0, int(cx) - R), min(w_img, int(cx) + R + 1), max(0, int(cy) - R), min(h_img, int(cy) + R + 1)
    sat = hsv[y0:y1, x0:x1, 1]
    hue_ok = warm_hue[y0:y1, x0:x1] > 0
    vals = sat[hue_ok & (sat >= 20)]
    if vals.size < 50:
        return
    t, _ = cv2.threshold(vals.reshape(-1, 1), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    loc = (hue_ok & (sat >= max(t, s_min))).astype(np.uint8) * 255
    loc, _ = _fill_holes(_clean(loc, _kernel_px(CHIP_CLOSE_PX)), cv2.bitwise_and(warm_hue[y0:y1, x0:x1], cv2.inRange(sat, 15, 255)), hsv[y0:y1, x0:x1, 2])
    dt = cv2.distanceTransform(loc, cv2.DIST_L2, 5)
    yy, xx = np.ogrid[y0:y1, x0:x1]
    near = ((xx - cx) ** 2 + (yy - cy) ** 2) <= r * r  # the same chip, not a neighbor
    dt_near = np.where(near, dt, 0)
    r2 = float(dt_near.max())
    if r2 < max(_px(CHIP_MIN_RADIUS) * 0.8, r * 0.6):
        return  # refinement would throw the chip away: keep the original estimate
    ys, xs = np.nonzero(dt_near >= r2 * 0.9)
    b["center"] = (float(x0 + xs.mean()), float(y0 + ys.mean()))
    b["r"] = r2
    b["area"] = float(np.pi * r2 * r2)
    b["box"] = (int(b["center"][0] - r2), int(b["center"][1] - r2), int(2 * r2), int(2 * r2))


_warm_s = {"value": None}
_green_s = {"value": None}


def _adaptive_saturation_min(hsv, hue_mask, limits, state):
    """Minimum saturation that separates a vivid chip from duller surfaces of a similar
    hue in this frame (wood, skin, the game's planks; blue that turns cyan when the
    image is too bright). Otsu split, only used when the frame really contains two
    groups; smoothed over frames so the threshold does not jump."""
    sat = hsv[::2, ::2, 1]  # every 4th pixel is plenty for the statistics
    s_vals = sat[(hue_mask[::2, ::2] > 0) & (sat >= 20)]
    target = float(limits[0])
    if s_vals.size >= 125:
        t, _ = cv2.threshold(s_vals.reshape(-1, 1), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        lo, hi = s_vals[s_vals < t], s_vals[s_vals >= t]
        # Glare on the chip may fall below this split; the glare completion puts it back.
        if lo.size and hi.size and float(hi.mean()) - float(lo.mean()) >= 40:
            target = float(np.clip(t, *limits))
    prev = state["value"]
    state["value"] = target if prev is None else prev + (target - prev) * 0.2
    return int(round(state["value"]))


def _warm_saturation_min(hsv, warm_hue):
    return _adaptive_saturation_min(hsv, warm_hue, WARM_S_LIMITS, _warm_s)


def detect_chips(hsv, rejected=None, bgr=None, scale=1.0):
    """Chip detection, optionally on a reduced image (`scale` < 1) for speed. Positions,
    radii and boxes in the result are always in full-resolution camera pixels."""
    if scale >= 0.999:
        _scale["k"] = 1.0
        return _detect_chips(hsv, rejected, bgr)
    if bgr is None:
        bgr = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
    small = cv2.resize(bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)  # resize BGR, not HSV (hue wraps)
    _scale["k"] = scale
    rej = [] if rejected is not None else None
    try:
        chips, masks = _detect_chips(cv2.cvtColor(small, cv2.COLOR_BGR2HSV), rej, small)
    finally:
        _scale["k"] = 1.0
    f = 1.0 / scale
    for c in chips:
        c["center"] = (c["center"][0] * f, c["center"][1] * f)
        c["r"] *= f
        c["area"] *= f * f
        c["box"] = tuple(int(v * f) for v in c["box"])
        if c.get("head") is not None:
            c["head"] = (c["head"][0] * f, c["head"][1] * f)
    if rejected is not None:
        for r in rej:
            r["box"] = tuple(int(v * f) for v in r["box"])
            rejected.append(r)
    full = (hsv.shape[1], hsv.shape[0])
    masks = {k: cv2.resize(m, full, interpolation=cv2.INTER_NEAREST) for k, m in masks.items()}
    return chips, masks


def _detect_chips(hsv, rejected=None, bgr=None):
    """Returns (chips, masks). Each chip: kind, color, center, r (px), heading
    (degrees in the camera image, redirect only), head (yellow centroid, px).
    `bgr` (optional): the frame, used to skip washed-out pixels."""
    if bgr is None:
        bgr = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
    # Washed-out pixels (two or more color channels at the maximum) have lost their
    # real color: overexposed blue turns cyan and would look like the green chip.
    # They are not used for the green chip.
    b, g, r = cv2.split(bgr)
    middle = cv2.max(cv2.min(b, g), cv2.min(cv2.max(b, g), r))  # middle channel value; >= 250 means 2+ channels clipped
    valid = cv2.inRange(middle, 0, 249)
    warm_hue = ranges_mask(hsv, WARM_RANGES)  # bright yellow (red+green clipped) stays yellow: no washed-out rule here
    s_min = _warm_saturation_min(hsv, warm_hue)
    warm_raw = cv2.bitwise_and(warm_hue, cv2.inRange(hsv[..., 1], s_min, 255))
    red_vivid = cv2.bitwise_and(warm_raw, cv2.bitwise_or(cv2.inRange(hsv[..., 0], 0, RED_HUE_MAX),
                                                         cv2.inRange(hsv[..., 0], 150, 180)))  # truly vivid red
    # Glare on the red chip is pink: warm, less saturated, and among the brightest pixels.
    # It belongs to the chip body (but is not used as chip color for the red/yellow split).
    v_warm = hsv[..., 2][warm_raw > 0]
    if v_warm.size >= 50:
        bright = int(GLARE_BRIGHTNESS * np.percentile(v_warm, 90))
        glare = cv2.bitwise_and(warm_hue, cv2.bitwise_and(cv2.inRange(hsv[..., 1], GLARE_S_MIN, 255),
                                                          cv2.inRange(hsv[..., 2], bright, 255)))
        warm_raw = cv2.bitwise_or(warm_raw, glare)
    green_hue = cv2.bitwise_and(ranges_mask(hsv, GREEN_RANGES), valid)
    green_raw = cv2.bitwise_and(green_hue, cv2.inRange(hsv[..., 1], _adaptive_saturation_min(hsv, green_hue, GREEN_S_LIMITS, _green_s), 255))
    hue_all = hsv[..., 0].astype(np.int16)
    np.subtract(hue_all, 180, out=hue_all, where=hue_all >= 150)  # 165..180 (red) becomes -15..0, so red is one range around 0
    chips = []

    # Red chip: the warm pixels together form the round chip.
    vch = hsv[..., 2]
    tinted = cv2.inRange(hsv[..., 1], 15, 255)  # glare keeps a little of the chip's color
    warm_tint = cv2.bitwise_and(warm_hue, tinted)
    warm, warm_holes = _fill_holes(_clean(warm_raw, _kernel_px(CHIP_CLOSE_PX)), warm_tint, vch)
    h_img, w_img = hsv.shape[:2]
    for b in _candidates(warm, warm_raw, warm_holes, rejected, "rood: ", warm_tint, vch):
        if not b.get("hull"):
            _refine_local(b, hsv, warm_hue, s_min)
        cx, cy = b["center"]
        R = int(b["r"] * 1.25) + 2  # the yellow segment may stick out of the red disc
        x0, x1, y0, y1 = max(0, int(cx) - R), min(w_img, int(cx) + R + 1), max(0, int(cy) - R), min(h_img, int(cy) + R + 1)
        yy, xx = np.ogrid[y0:y1, x0:x1]
        d2 = (xx - cx) ** 2 + (yy - cy) ** 2
        disc, wide = d2 <= b["r"] ** 2, d2 <= (b["r"] * 1.25) ** 2
        disc_px = max(1, np.count_nonzero(disc))
        hue = hue_all[y0:y1, x0:x1]
        # Inside a found chip a low saturation limit is used: a pale yellow segment (glare) must
        # count, and there is no wood inside the chip to keep out.
        sel = (warm_hue[y0:y1, x0:x1] > 0) & (hsv[y0:y1, x0:x1, 1] >= CHIP_INSIDE_S_MIN) & wide
        vals = hue[sel]
        why = None
        if vals.size < 20:
            why = "te weinig kleur"
        else:
            # Split the chip's hues in two groups (Otsu): body (red) and segment (yellow).
            scaled = np.clip((vals + 20) * 4, 0, 255).astype(np.uint8).reshape(-1, 1)
            t, _ = cv2.threshold(scaled, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            thr = t / 4.0 - 20
            body, seg = sel & (hue <= thr), sel & (hue > thr)
            body_hue = float(hue[body].mean()) if body.any() else 99.0
            seg_hue = float(hue[seg].mean()) if seg.any() else -99.0
            colored = max(1, np.count_nonzero(sel))
            red_frac = np.count_nonzero(body) / colored   # shares of the colored part: glare does not count
            yel_frac = np.count_nonzero(seg) / colored
            glare = 1 - np.count_nonzero(sel & disc) / disc_px
            vivid = np.count_nonzero(red_vivid[y0:y1, x0:x1][disc]) / disc_px
            if glare > GLARE_MAX:
                why = f"te veel glans ({glare:.0%})"
            elif vivid < RED_VIVID_MIN:
                why = f"te weinig fel rood ({vivid:.0%})"
            elif body_hue > RED_HUE_MAX:
                why = f"niet rood (tint {body_hue:.0f})"
            elif seg_hue - body_hue < HUE_GAP_MIN:
                why = f"geen geel segment (tintverschil {seg_hue - body_hue:.0f})"
            elif red_frac < RED_MIN_FRACTION:
                why = f"te weinig rood ({red_frac:.0%})"
            elif not YELLOW_FRACTION[0] <= yel_frac <= YELLOW_FRACTION[1]:
                why = f"geel segment te {'klein' if yel_frac < YELLOW_FRACTION[0] else 'groot'} ({yel_frac:.0%})"
        if why:
            if rejected is not None:
                rejected.append({"box": b["box"], "reason": f"rood: {why}"})
            continue
        ys, xs = np.nonzero(seg)
        hx, hy = x0 + xs.mean(), y0 + ys.mean()
        if np.hypot(hx - cx, hy - cy) < b["r"] * 0.15:
            if rejected is not None:
                rejected.append({"box": b["box"], "reason": "rood: richting onduidelijk"})
            continue  # yellow is not on one side: no reliable direction
        b.update(kind="redirect", color="red", head=(hx, hy),
                 heading=float(np.degrees(np.arctan2(hy - cy, hx - cx)) % 360))
        chips.append(b)

    # Green chip: a round green disc (printed text is closed by CHIP_CLOSE_PX).
    green_tint = cv2.bitwise_and(green_hue, tinted)
    green, green_holes = _fill_holes(_clean(green_raw, _kernel_px(CHIP_CLOSE_PX)), None, vch)  # printed text: always part of the chip
    for b in _candidates(green, green_raw, green_holes, rejected, "groen: ", green_tint, vch):
        b.update(kind="split", color="green", head=None, heading=None)
        chips.append(b)
    hue8 = hsv[..., 0]  # for the mask window only
    red_view = cv2.bitwise_and(warm_raw, cv2.bitwise_or(cv2.inRange(hue8, 0, RED_HUE_MAX), cv2.inRange(hue8, 150, 180)))
    yellow_view = cv2.bitwise_and(warm_raw, cv2.inRange(hue8, RED_HUE_MAX + 4, 40))
    return _largest_first(chips), {"red": red_view, "yellow": yellow_view, "green": green_raw}


class ChipTracker:
    """Gives chips a stable id and smooths position and heading.

    A new chip is only reported after TRACK_CONFIRM_FRAMES detections; a chip that
    is briefly not detected is kept for TRACK_HOLD_S seconds ("held"). When a chip
    is lifted and put down elsewhere, the held track is reused, so the game sees
    one chip moving instead of an old and a new one."""

    def __init__(self):
        self.tracks = []
        self.next_id = 1
        self.size = None      # typical chip radius seen recently (all chips are the same size)
        self.size_t = -1e9

    @staticmethod
    def _unit(deg):
        return np.cos(np.radians(deg)), np.sin(np.radians(deg))

    def update(self, detections, now):
        if self.size is not None and now - self.size_t < CHIP_SIZE_MEMORY_S:
            # much smaller than the chips seen before: noise or a game element, not a chip
            detections = [d for d in detections if d["r"] >= CHIP_SIZE_RATIO_MIN * self.size]
        for kind, cfg in CHIP_KINDS.items():
            dets = sorted([d for d in detections if d["kind"] == kind], key=lambda d: d["area"], reverse=True)
            dets = dets[: cfg.get("max_objects", 1)]
            tracks = [t for t in self.tracks if t["kind"] == kind]
            used = set()
            pairs = sorted(((np.hypot(d["center"][0] - t["x"], d["center"][1] - t["y"]), i, j)
                            for i, d in enumerate(dets) for j, t in enumerate(tracks)), key=lambda p: p[0])
            matched = {}
            for dist, i, j in pairs:
                if i in matched or j in used:
                    continue
                if dist <= max(3 * tracks[j]["r"], 60):
                    matched[i] = j
                    used.add(j)
            # Unmatched detection: reuse a track of the same kind that is currently
            # missing (the chip was picked up and put down elsewhere).
            for i, d in enumerate(dets):
                if i in matched:
                    continue
                spare = [j for j, t in enumerate(tracks) if j not in used and t["last"] < now]
                if spare:
                    j = max(spare, key=lambda j: tracks[j]["hits"])
                    matched[i] = j
                    used.add(j)
                    tracks[j]["jump"] = True
            for i, d in enumerate(dets):
                if i in matched:
                    self._apply(tracks[matched[i]], d, now)
                else:
                    t = {"id": self.next_id, "kind": kind, "color": d["color"], "hits": 0, "last": now,
                         "x": d["center"][0], "y": d["center"][1], "r": d["r"], "hdx": None, "hdy": None, "jump": True}
                    self.next_id += 1
                    self._apply(t, d, now)
                    self.tracks.append(t)
        self.tracks = [t for t in self.tracks
                       if now - t["last"] <= (TRACK_HOLD_S if t["hits"] >= TRACK_CONFIRM_FRAMES else 0.25)]
        live = [t["r"] for t in self.tracks if t["hits"] >= TRACK_CONFIRM_FRAMES and t["last"] == now]
        if live:
            r = float(np.median(live))
            self.size = r if self.size is None else self.size + (r - self.size) * 0.1
            self.size_t = now
        return [self._out(t, now) for t in self.tracks if t["hits"] >= TRACK_CONFIRM_FRAMES]

    def _apply(self, t, d, now):
        cx, cy = d["center"]
        dt = max(0.0, now - t["last"]) or 1 / 30
        jump = t.pop("jump", False) or np.hypot(cx - t["x"], cy - t["y"]) > t["r"]
        k = 1.0 if jump else 1 - np.exp(-dt / TRACK_POS_SMOOTH_S)
        t["x"] += (cx - t["x"]) * k
        t["y"] += (cy - t["y"]) * k
        t["r"] += (d["r"] - t["r"]) * (1.0 if jump else 0.3)
        if d.get("heading") is not None:
            ux, uy = self._unit(d["heading"])
            if t["hdx"] is None or jump:
                t["hdx"], t["hdy"] = ux, uy
            else:
                a = 1 - np.exp(-dt / TRACK_HEADING_SMOOTH_S)
                vx, vy = t["hdx"] * (1 - a) + ux * a, t["hdy"] * (1 - a) + uy * a
                n = np.hypot(vx, vy) or 1.0
                t["hdx"], t["hdy"] = vx / n, vy / n
        t["hits"] += 1
        t["last"] = now
        t["box"] = d["box"]

    def _out(self, t, now):
        heading = None if t["hdx"] is None else float(np.degrees(np.arctan2(t["hdy"], t["hdx"])) % 360)
        return {"kind": t["kind"], "color": t["color"], "id": t["id"], "center": (t["x"], t["y"]), "r": t["r"],
                "heading": heading, "held": t["last"] < now, "box": t.get("box", (0, 0, 0, 0)), "area": np.pi * t["r"] ** 2}


def rects_overlap(a, b):
    """Do two rotated rectangles (cx, cy, L, S, th in degrees) overlap? Separating axis test; both are shrunk by
    OVERLAP_IN of their short side first, so blocks lying against each other do not count."""
    def shrunk(r):
        cx, cy, L, S, th = r
        d = OVERLAP_IN * min(L, S)
        t = np.radians(th)
        return cx, cy, max(1.0, L / 2 - d), max(1.0, S / 2 - d), np.cos(t), np.sin(t)
    ax_, ay_, ahw, ahh, ac, as_ = shrunk(a)
    bx_, by_, bhw, bhh, bc, bs = shrunk(b)
    dx, dy = bx_ - ax_, by_ - ay_
    for ux, uy in ((ac, as_), (-as_, ac), (bc, bs), (-bs, bc)):
        ra = ahw * abs(ac * ux + as_ * uy) + ahh * abs(-as_ * ux + ac * uy)
        rb = bhw * abs(bc * ux + bs * uy) + bhh * abs(-bs * ux + bc * uy)
        if abs(dx * ux + dy * uy) > ra + rb:
            return False
    return True


def _track_rect(t):
    return (t["cx"], t["cy"], t["L"], t["S"], t["th"])


class BlockTracker:
    """Stable white blocks: same confirm/hold rules as the chips, smoothed rectangle
    (center, sides, orientation with 180-degree symmetry)."""

    def __init__(self):
        self.tracks = []
        self.next_id = 1

    def update(self, detections, now, mask=None, hsv=None):
        dets = []
        # the same block found twice (two colour profiles, or a second shape at another angle): keep the biggest
        for d in sorted((d for d in detections if d.get("rect")), key=lambda d: d["rect"][2] * d["rect"][3], reverse=True):
            if not any(rects_overlap(d["rect"], e["rect"]) for e in dets):
                dets.append(d)
        used, matched = set(), {}
        pairs = sorted(((np.hypot(d["rect"][0] - t["cx"], d["rect"][1] - t["cy"]), i, j)
                        for i, d in enumerate(dets) for j, t in enumerate(self.tracks)), key=lambda p: p[0])
        for dist, i, j in pairs:
            if i in matched or j in used:
                continue
            if dist <= max(0.5 * self.tracks[j]["L"], 60):
                matched[i] = j
                used.add(j)
        for i, d in enumerate(dets):
            cx, cy, L, S, th = d["rect"]
            if i not in matched:
                # inside (or over) a block that is already there: that block seen again, not a new one
                if any(rects_overlap(d["rect"], _track_rect(t)) for t in self.tracks):
                    continue
                self.tracks.append({"id": self.next_id, "cx": cx, "cy": cy, "L": L, "S": S, "th": th,
                                    "hits": 1, "last": now, "box": d["box"], "still": now, "locked": False,
                                    "n_still": 0, "seen_still": 0})
                self.next_id += 1
                continue
            t = self.tracks[matched[i]]
            # same place and the same shape? otherwise the "still" timer restarts (and a locked block is moved)
            moved = np.hypot(cx - t["cx"], cy - t["cy"]) > LOCK_MOVE_MAX * max(t["S"], 1)
            reshaped = abs(L - t["L"]) > LOCK_SIZE_MAX * t["L"] or abs(S - t["S"]) > LOCK_SIZE_MAX * t["S"]
            if moved or reshaped:
                t["still"] = now
                t["n_still"] = t["seen_still"] = 0
                if t["locked"]:  # a locked block that jumps or changes shape is not the same block: unlock it
                    t["locked"] = False
                    print(f'[blok] #{t["id"]} losgelaten: verschoven of andere vorm')
            t["seen_still"] += 1
            dt = max(0.0, now - t["last"]) or 1 / 30
            k = 1.0 if np.hypot(cx - t["cx"], cy - t["cy"]) > 0.5 * t["S"] else 1 - np.exp(-dt / TRACK_POS_SMOOTH_S)
            t["cx"] += (cx - t["cx"]) * k
            t["cy"] += (cy - t["cy"]) * k
            t["L"] += (L - t["L"]) * k
            t["S"] += (S - t["S"]) * k
            # orientation: smooth the doubled angle (0 and 180 degrees are the same rectangle)
            a = 1.0 if k == 1.0 else 1 - np.exp(-dt / TRACK_HEADING_SMOOTH_S)
            v = np.array([np.cos(np.radians(2 * t["th"])), np.sin(np.radians(2 * t["th"]))]) * (1 - a) + \
                np.array([np.cos(np.radians(2 * th)), np.sin(np.radians(2 * th))]) * a
            t["th"] = float(np.degrees(np.arctan2(v[1], v[0])) / 2 % 180)
            t["hits"] += 1
            t["last"] = now
            t["box"] = d["box"]
            t["seen"] = now
            if (not t["locked"] and t["hits"] >= TRACK_CONFIRM_FRAMES and now - t["still"] >= LOCK_AFTER_S
                    and t["seen_still"] >= LOCK_SEEN_MIN * max(t["n_still"], 1)):
                sig = _rect_look(mask, hsv, t)
                if sig is not None and sig["cov"] - sig["ring"] >= LOCK_STANDOUT_AT_LOCK:
                    t["locked"] = True
                    t["sig"] = sig
                    print(f'[blok] #{t["id"]} vastgezet')
        for t in self.tracks:
            t["n_still"] = t.get("n_still", 0) + 1  # frames since the block lies still (detected or not)
        # A locked block that was not detected this frame stays as long as its shape is still (partly) there:
        # enough of its rectangle has block colour, clearly more than right around it, and it still looks the same.
        if mask is not None and hsv is not None:
            for j, t in enumerate(self.tracks):
                if t["locked"] and j not in used and now - t.get("seen", now) <= LOCK_MAX_UNSEEN_S:
                    look = _rect_look(mask, hsv, t)
                    if (look is not None and look["cov"] >= LOCK_KEEP_MIN
                            and look["cov"] - look["ring"] >= LOCK_STANDOUT_MIN
                            and abs(look["v"] - t["sig"]["v"]) <= LOCK_V_DIFF_MAX
                            and abs(look["s"] - t["sig"]["s"]) <= LOCK_S_DIFF_MAX):
                        t["last"] = now
        keep = [t for t in self.tracks
                if now - t["last"] <= (TRACK_HOLD_S if t["hits"] >= TRACK_CONFIRM_FRAMES else 0.25)]
        for t in self.tracks:
            if t["locked"] and t not in keep:
                print(f'[blok] #{t["id"]} losgelaten: vorm weg of te lang niet herkend')
        self.tracks = keep
        for t in self.tracks:  # recognition rate per block: share of the recent frames in which it was really detected
            hist = t.setdefault("hist", [])
            hist.append((now, t.get("seen", t["last"]) == now))
            while hist and now - hist[0][0] > RATE_WINDOW_S:
                hist.pop(0)
            t["rate"] = 100.0 * sum(1 for _, ok in hist if ok) / len(hist)
        return [dict(t, held=t.get("seen", t["last"]) < now) for t in self.tracks if t["hits"] >= TRACK_CONFIRM_FRAMES]


def _rect_look(mask, hsv, t):
    """How a tracked block's rectangle looks now: share with block colour inside (cov) and in a ring right
    around it (ring), and the median brightness (v) and saturation (s) inside. None when it is off-frame."""
    if mask is None or hsv is None:
        return None
    pts = np.array([_ints(x, y) for x, y in block_corners(t)], np.int32)
    pad = max(6, int(0.25 * t["S"]))
    x0, y0 = np.maximum(pts.min(axis=0) - pad, 0)
    x1, y1 = pts.max(axis=0) + pad + 1
    x1, y1 = min(x1, mask.shape[1]), min(y1, mask.shape[0])
    if x1 <= x0 or y1 <= y0:
        return None
    poly = np.zeros((y1 - y0, x1 - x0), np.uint8)
    cv2.fillPoly(poly, [pts - (x0, y0)], 255)
    grown = cv2.dilate(poly, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * pad + 1, 2 * pad + 1)))
    inside, ring = poly > 0, (grown > 0) & (poly == 0)
    if not inside.any():
        return None
    m = mask[y0:y1, x0:x1] > 0
    h = hsv[y0:y1, x0:x1]
    sel = inside & m if (inside & m).any() else inside  # the look of the part that still has block colour (a hand is not)
    return {"cov": float(np.mean(m[inside])), "ring": float(np.mean(m[ring])) if ring.any() else 0.0,
            "v": float(np.median(h[..., 2][sel])), "s": float(np.median(h[..., 1][sel]))}


def block_corners(b):
    """Four corners (camera px) of a tracked block, in order around the rectangle."""
    a = np.radians(b["th"])
    ux, uy = np.cos(a) * b["L"] / 2, np.sin(a) * b["L"] / 2
    vx, vy = -np.sin(a) * b["S"] / 2, np.cos(a) * b["S"] / 2
    cx, cy = b["cx"], b["cy"]
    return [(cx - ux - vx, cy - uy - vy), (cx + ux - vx, cy + uy - vy), (cx + ux + vx, cy + uy + vy), (cx - ux + vx, cy - uy + vy)]


# ============================================================
# Coordinates: camera pixels -> normalized play area (0..1)
# ============================================================
class Mapper:
    def __init__(self, corners):
        self.corners = corners
        self.matrix = None
        if corners is not None:
            src = np.array(corners, np.float32)
            dst = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], np.float32)
            self.matrix = cv2.getPerspectiveTransform(src, dst)

    def raw(self, cx, cy, frame_w, frame_h):
        """Normalized coordinates without bounds check (helper points such as the chip rim)."""
        if self.matrix is None:
            return cx / frame_w, cy / frame_h
        pt = np.array([[[cx, cy]]], np.float32)
        nx, ny = cv2.perspectiveTransform(pt, self.matrix)[0][0]
        return float(nx), float(ny)

    def normalize(self, cx, cy, frame_w, frame_h):
        """Returns (nx, ny), or None if the point lies outside the play area."""
        nx, ny = self.raw(cx, cy, frame_w, frame_h)
        margin = 0.02
        if not (-margin <= nx <= 1 + margin and -margin <= ny <= 1 + margin):
            return None
        return min(1.0, max(0.0, float(nx))), min(1.0, max(0.0, float(ny)))


exposure_text = {"value": ""}  # current exposure description, sent along to the game


def build_payload(blocks, mapper, frame_w, frame_h, chips=()):
    items = []
    # White blocks (walls): center plus the four corners, mapped by the browser with its
    # own calibration (covers perspective and mirroring).
    for b in blocks:
        norm = mapper.normalize(b["cx"], b["cy"], frame_w, frame_h)
        if norm is None:
            continue
        corners = [mapper.raw(x, y, frame_w, frame_h) for x, y in block_corners(b)]
        items.append({
            "id": f'white-{b["id"]}',
            "kind": "block",
            "color": "white",
            "nx": round(norm[0], 4),
            "ny": round(norm[1], 4),
            "corners": [[round(x, 4), round(y, 4)] for x, y in corners],
            "angle": round(b["th"], 1),
            "area": int(b["L"] * b["S"]),
            "held": bool(b["held"]),
        })
    # Chips: kind, position, rim point (gives the size on the canvas) and, for the
    # red chip, the yellow segment as a heading point. The browser maps these
    # points with its own calibration, so perspective and mirroring are included.
    for c in chips:
        norm = mapper.normalize(*c["center"], frame_w, frame_h)
        if norm is None:
            continue
        cx, cy = c["center"]
        rim = mapper.raw(cx + c["r"], cy, frame_w, frame_h)
        item = {
            "id": f'{c["color"]}-{c["id"]}',
            "kind": c["kind"],
            "color": c["color"],
            "nx": round(norm[0], 4),
            "ny": round(norm[1], 4),
            "rim": [round(rim[0], 4), round(rim[1], 4)],
            "area": int(c["area"]),
            "held": bool(c["held"]),
        }
        if c["heading"] is not None:
            a = np.radians(c["heading"])
            head = mapper.raw(cx + np.cos(a) * c["r"], cy + np.sin(a) * c["r"], frame_w, frame_h)
            item["head"] = [round(head[0], 4), round(head[1], 4)]
            item["angle"] = round(c["heading"], 1)
        items.append(item)
    primary = items[0] if items else None
    return {
        "exposure": exposure_text["value"],
        "type": "camera",
        "v": 1,
        "ts": int(time.time() * 1000),
        "detected": primary is not None,
        "nx": primary["nx"] if primary else None,
        "ny": primary["ny"] if primary else None,
        "objects": items,
    }


# ============================================================
# WebSocket
# ============================================================
clients = set()
last_message = None
remote_keys = []          # keys sent by the game (the browser has focus, not the camera window)
remote_cal = []           # automatic screen calibration requests from the game
REMOTE_KEYS = "[]-=+,.bBaA"


async def websocket_handler(websocket, *args):
    """*args: older websockets versions also pass 'path'."""
    clients.add(websocket)
    print(f"Browser verbonden ({len(clients)} client(s)).")
    try:
        if last_message is not None:
            await websocket.send(last_message)  # send the current state right away
        async for raw in websocket:  # control keys pressed in the game window
            try:
                msg = json.loads(raw)
            except (TypeError, ValueError):
                continue
            if isinstance(msg, dict) and msg.get("type") == "key" and isinstance(msg.get("key"), str) \
                    and len(msg["key"]) == 1 and msg["key"] in REMOTE_KEYS:
                remote_keys.append(ord(msg["key"]))
            elif isinstance(msg, dict) and msg.get("type") == "cal" and msg.get("cmd") in ("ref", "point", "edges", "cancel"):
                remote_cal.append(msg)
    except websockets.exceptions.ConnectionClosed:
        pass
    finally:
        clients.discard(websocket)
        print(f"Browserverbinding gesloten ({len(clients)} client(s)).")


async def _send(client, message):
    try:
        await asyncio.wait_for(client.send(message), timeout=0.5)
    except (websockets.exceptions.ConnectionClosed, asyncio.TimeoutError, OSError):
        clients.discard(client)


async def send_all(data):
    """Send a message to all browsers without making it the 'current state' for new clients."""
    message = json.dumps(data, separators=(",", ":"))
    if clients:
        await asyncio.gather(*(_send(c, message) for c in list(clients)))


async def broadcast(data):
    global last_message
    last_message = json.dumps(data, separators=(",", ":"))
    if clients:
        await asyncio.gather(*(_send(c, last_message) for c in list(clients)))


# ============================================================
# Preview
# ============================================================
_last_hsv = {"img": None}


def on_mouse(event, x, y, flags, param):
    if event == cv2.EVENT_LBUTTONDOWN and (flags & cv2.EVENT_FLAG_SHIFTKEY) and _last_hsv["img"] is not None:
        teach_at(_last_hsv["img"], x, y)  # Shift + click on a block: learn its colour
        return
    if event == cv2.EVENT_LBUTTONDOWN:
        hsv = _last_hsv["img"]
        extra = ""
        if hsv is not None and 0 <= y < hsv.shape[0] and 0 <= x < hsv.shape[1]:
            h, s, v = (int(n) for n in hsv[y, x])
            extra = f"  HSV=({h}, {s}, {v})"
        print(f"Klik in camerabeeld: ({x}, {y}){extra}")


DRAW_LIMIT = 100000  # px; OpenCV 5 rejects coordinates beyond 32 bits, and nothing that far away is visible anyway
_draw_warned = set()


def _ints(*values):
    """Plain Python ints for OpenCV drawing (OpenCV 5 rejects NumPy scalars and values
    beyond 32 bits as points). Non-finite or absurd values are clamped."""
    out = []
    for v in values:
        f = float(v)
        out.append(0 if not np.isfinite(f) else int(round(min(DRAW_LIMIT, max(-DRAW_LIMIT, f)))))
    return tuple(out)


def _box_ok(box, what):
    """False (and a one-time message) for a box with impossible values, so its source can be found."""
    try:
        ok = len(box) == 4 and all(np.isfinite(float(v)) and abs(float(v)) < DRAW_LIMIT for v in box)
    except (TypeError, ValueError):
        ok = False
    if not ok and what not in _draw_warned:
        _draw_warned.add(what)
        print(f"Let op: kader met onmogelijke waarden overgeslagen in de preview ({what}): {box!r}")
    return ok


def mask_preview(white_mask, chip_masks):
    """Color-coded mask: white = test object, red/yellow/green = chip colors."""
    out = cv2.cvtColor(white_mask, cv2.COLOR_GRAY2BGR) // 2
    if chip_masks:
        out[chip_masks["red"] > 0] = (40, 40, 230)
        out[chip_masks["green"] > 0] = (60, 200, 60)
        out[chip_masks["yellow"] > 0] = (0, 220, 255)
    return out


def draw_chips(frame, chips):
    for c in chips:
        cx, cy, r = _ints(c["center"][0], c["center"][1], c["r"])
        col = (40, 40, 230) if c["kind"] == "redirect" else (60, 200, 60)
        cv2.circle(frame, (cx, cy), r + 4, (255, 255, 255) if not c["held"] else (160, 160, 160), 2)
        cv2.circle(frame, (cx, cy), r, col, 3)
        label = "splits" if c["kind"] == "split" else "stroom"
        if c["heading"] is not None:
            a = np.radians(c["heading"])
            tip = _ints(cx + np.cos(a) * (r + 40), cy + np.sin(a) * (r + 40))
            cv2.arrowedLine(frame, (cx, cy), tip, (0, 220, 255), 3, tipLength=0.25)
            label += f' {c["heading"]:.0f} deg'
        if c["held"]:
            label += " (vastgehouden)"
        cv2.putText(frame, f'#{c["id"]} {label}', (cx - r, max(20, cy - r - 10)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, col, 2)


def draw_blocks(frame, blocks):
    for b in blocks:
        pts = np.array([_ints(x, y) for x, y in block_corners(b)], np.int32).reshape(-1, 1, 2)
        col = (255, 200, 0) if b.get("locked") else (0, 255, 0) if not b["held"] else (160, 160, 160)
        cv2.polylines(frame, [pts], True, col, 3)
        x, y = _ints(b["cx"], b["cy"])
        tag = " (vastgezet)" if b.get("locked") else ""
        rate = f' {b["rate"]:.0f}%' if b.get("rate") is not None else ""  # recognition over the last RATE_WINDOW_S s
        cv2.putText(frame, f'#{b["id"]} blok{rate}{tag}{" (vastgehouden)" if b["held"] else ""}', (x - 40, y),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, col, 2)


def draw_preview(frame, objects, payload, mapper, fps, n_clients, rejected=()):
    for r in rejected:
        if not _box_ok(r["box"], r.get("reason", "?")):
            continue
        x, y, w, h = _ints(*r["box"])
        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 0, 255), 2)
        cv2.putText(frame, f'genegeerd: {r["reason"]}', (x + 6, y + 22),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2)
    if mapper.corners is not None:
        pts = np.array(mapper.corners, np.int32).reshape(-1, 1, 2)
        cv2.polylines(frame, [pts], True, (255, 200, 0), 2)
    for obj in objects:  # raw white detections (tracked blocks are drawn by draw_blocks)
        if not _box_ok(obj["box"], "wit object"):
            continue
        x, y, w, h = _ints(*obj["box"])
        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 160, 0), 1)
    if payload["detected"]:
        info = f'nx={payload["nx"]:.3f} ny={payload["ny"]:.3f}'
    else:
        info = "geen object"
    cv2.putText(frame, info, (20, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)
    cv2.putText(frame, f"{fps:4.1f} fps | browsers: {n_clients} | Q/Esc = stop",
                (20, frame.shape[0] - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)


_window_seen = False


def window_closed():
    """True if the user closed the camera window with its close button."""
    global _window_seen
    try:
        visible = cv2.getWindowProperty(WINDOW_CAMERA, cv2.WND_PROP_VISIBLE)
    except cv2.error:
        return _window_seen
    if visible >= 1:
        _window_seen = True
        return False
    return _window_seen  # some backends never report 'visible'


# ============================================================
# Automatic screen calibration (key K in the game)
# ============================================================
# The game blacks out the playing field and shows one bright square at a time at a known
# position. The bridge finds that square as the difference with the black screen and reports
# its camera position. The game measures the four corners of the field and computes the
# camera -> screen mapping (perspective) from them. Then it lights the whole field once: the
# outline of that lit area (straight edges on the screen, bent by the webcam lens) lets the game
# correct the lens curvature without extra points.
CAL_SETTLE_S = 0.3       # minimum wait after a screen change (display + camera delay)
CAL_REF_S = 1.0          # the black reference is the darkest value per pixel over this period
CAL_STABLE = 3           # a marker counts when it is at the same spot in this many frames in a row
CAL_MOVED_PX = 20        # ... and not at the spot of the previous marker (the screen has not changed yet)
CAL_POINT_TIMEOUT_S = 4.0
CAL_DIFF_MIN = 35        # minimum brightness increase of the marker (0..255)


def measure_marker(ref, cur):
    """Centroid (camera px) of the brightest new spot in `cur` compared with `ref`, or a reason."""
    diff = cv2.GaussianBlur(cur - ref, (0, 0), 1.5)
    peak = float(diff.max())
    if peak < CAL_DIFF_MIN:
        return None, f"markering niet gezien (helderheidsverschil {peak:.0f})"
    mask = (diff >= max(CAL_DIFF_MIN * 0.6, 0.5 * peak)).astype(np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(mask)
    if n < 2:
        return None, "markering niet gezien"
    order = np.argsort(stats[1:, cv2.CC_STAT_AREA])[::-1] + 1
    big = order[0]
    area = int(stats[big, cv2.CC_STAT_AREA])
    if area < 12:
        return None, "markering te klein"
    if len(order) > 1 and stats[order[1], cv2.CC_STAT_AREA] > 0.5 * area:
        return None, "meerdere oplichtende plekken (beweegt er iets, of staat de game niet op het volle scherm?)"
    ys, xs = np.nonzero(lab == big)
    w = diff[ys, xs] - diff[ys, xs].min() + 1e-3
    return (float((xs * w).sum() / w.sum()), float((ys * w).sum() / w.sum())), None


CAL_EDGE_DEBUG_FILE = os.path.join(os.path.dirname(SETTINGS_FILE), "kalibratie_rand.png")


def measure_field_edges(ref, cur, region=None, max_pts=240):
    """Outline (camera px) of the lit playing field in `cur` compared with `ref`, or a reason.
    Holes inside the field (dark reflections) do not matter: only the outer outline is used.
    region: polygon (camera px) outside which nothing counts, so lamps or reflections elsewhere in the
    image (which flicker or change with the camera exposure) cannot become part of the outline.
    A picture of the measurement is saved as kalibratie_rand.png next to this script."""
    diff = cv2.GaussianBlur(cur - ref, (0, 0), 1.5)
    keep = np.ones(diff.shape, np.uint8)
    if region is not None:
        keep[:] = 0
        cv2.fillPoly(keep, [np.round(region).astype(np.int32)], 1)
        diff = np.where(keep > 0, diff, 0).astype(np.float32)
    vals = diff[keep > 0]
    if vals.size == 0:
        return None, "zoekgebied valt buiten het camerabeeld"
    # The lit field is far from evenly bright (vignetting, lamps reflected in the screen), so a threshold
    # relative to the brightest spot cuts dim parts away. Instead: just above the dark background around
    # the field (the search area is larger than the field, so its darkest 10% is background).
    peak, bg = float(np.percentile(vals, 99.5)), float(np.percentile(vals, 10))
    if peak - bg < CAL_DIFF_MIN:
        return None, f"speelveld niet gezien (helderheidsverschil {peak - bg:.0f})"
    mask = ((diff >= bg + 0.15 * (peak - bg)) & (keep > 0)).astype(np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))  # dark spots (reflected lamps) inside the field
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not contours:
        return None, "speelveld niet gezien"
    c = max(contours, key=cv2.contourArea)
    try:  # picture of the measurement: brightness step (grey), search area (blue), outline found (green)
        dbg = cv2.cvtColor(np.clip(diff * (200.0 / max(peak, 1.0)), 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
        if region is not None:
            cv2.polylines(dbg, [np.round(region).astype(np.int32).reshape(-1, 1, 2)], True, (255, 120, 0), 2)
        cv2.drawContours(dbg, [c], -1, (0, 255, 0), 2)
        cv2.imwrite(CAL_EDGE_DEBUG_FILE, dbg)
    except Exception:
        pass
    if cv2.contourArea(c) < 0.02 * mask.shape[0] * mask.shape[1]:
        return None, "speelveld te klein in beeld"
    pts = c.reshape(-1, 2).astype(np.float64)
    return pts[::max(1, len(pts) // max_pts)], None


def edge_region(quad, mapper, frame_w, frame_h, grow=1.45):
    """Search area for the field outline: the quad of the four measured corner markers (normalized,
    as sent by the game), back in camera px and enlarged around its centre (the markers sit a bit
    inside the field; the field edges lie beyond them). None if no usable quad was sent."""
    try:
        q = np.array(quad, np.float64).reshape(4, 2)
        if not np.all(np.isfinite(q)):
            return None
    except (TypeError, ValueError):
        return None
    if mapper.matrix is None:
        px = q * [frame_w, frame_h]
    else:
        px = cv2.perspectiveTransform(q.reshape(-1, 1, 2).astype(np.float32), np.linalg.inv(mapper.matrix)).reshape(-1, 2)
    c = px.mean(axis=0)
    return c + (px - c) * grow


# ============================================================
# Reference image of the empty playing field (key B)
# ============================================================
def load_reference():
    if not os.path.exists(REFERENCE_FILE):
        print("Geen referentiebeeld. Haal alle blokken weg en druk B in het cameravenster: reflecties en\n"
              "  vaste speelelementen tellen daarna niet meer als blok.")
        return None
    ref = cv2.imread(REFERENCE_FILE, cv2.IMREAD_GRAYSCALE)
    col = cv2.imread(REFERENCE_COLOR_FILE, cv2.IMREAD_COLOR) if os.path.exists(REFERENCE_COLOR_FILE) else None
    ref_color["hsv"] = cv2.cvtColor(col, cv2.COLOR_BGR2HSV) if col is not None else None
    print(f"Referentiebeeld van het lege speelveld geladen ({os.path.basename(REFERENCE_FILE)}).")
    return ref


def save_reference(sensor):
    hsv = cv2.cvtColor(sensor, cv2.COLOR_BGR2HSV)
    ref = hsv[..., 2]
    ref_color["hsv"] = hsv
    ok = cv2.imwrite(REFERENCE_FILE, ref) and cv2.imwrite(REFERENCE_COLOR_FILE, sensor)
    print("Referentiebeeld vastgelegd: alles wat nu in beeld is, telt niet als blok." if ok
          else "Referentiebeeld opslaan mislukt.")
    return ref


# ============================================================
# Playing field (measured during the calibration, key K in the game)
# ============================================================
# The calibration lights the whole field and measures its outline. That outline is remembered here: from then on
# blocks are only looked for inside the field, so things around it (the table, cables, shoes, the screen bezel)
# are ignored. Key R in the camera window forgets the field: then the whole camera image is used again.
FIELD_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "camera_speelveld.json")
FIELD_MARGIN_PX = 10   # the field is taken this much larger, so a block on the very edge still counts
field = {"poly": None, "size": None, "mask": None}


def set_field(poly, size, save=True):
    field["poly"] = None if poly is None else np.asarray(poly, np.float32).reshape(-1, 2)
    field["size"] = None if poly is None else (int(size[0]), int(size[1]))
    field["mask"] = None
    if not save:
        return
    try:
        if poly is None:
            if os.path.exists(FIELD_FILE):
                os.remove(FIELD_FILE)
        else:
            with open(FIELD_FILE, "w", encoding="utf-8") as f:
                json.dump({"size": list(field["size"]), "poly": [[round(float(x), 1), round(float(y), 1)] for x, y in field["poly"]]}, f)
    except OSError as e:
        print(f"Let op: {os.path.basename(FIELD_FILE)} niet opgeslagen ({e}).")


def load_field():
    try:
        with open(FIELD_FILE, encoding="utf-8") as f:
            data = json.load(f)
        poly = [(float(x), float(y)) for x, y in data["poly"]]
        if len(poly) >= 3:
            set_field(poly, data["size"], save=False)
            print(f"Speelveld geladen: blokken worden alleen binnen het speelveld gezocht (R = hele camerabeeld).")
            return
    except FileNotFoundError:
        pass
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"Let op: {os.path.basename(FIELD_FILE)} niet leesbaar ({e}).")
    print("Nog geen speelveld: de bridge zoekt in het hele camerabeeld. Kalibreer met K in de game om dat te beperken.")


def field_mask(shape):
    """255 inside the (slightly enlarged) playing field, 0 outside; None when no field is known for this image size."""
    h, w = shape[:2]
    if field["poly"] is None or field["size"] != (w, h):
        return None
    if field["mask"] is None or field["mask"].shape != (h, w):
        m = np.zeros((h, w), np.uint8)
        cv2.fillPoly(m, [np.round(field["poly"]).astype(np.int32)], 255)
        if FIELD_MARGIN_PX > 0:
            k = 2 * FIELD_MARGIN_PX + 1
            m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        field["mask"] = m
    return field["mask"]


# ============================================================
# Exposure settings: load / save / keys
# ============================================================
def load_exposure(args):
    global BLOCK_MODE
    st = {"auto": EXPOSURE_AUTO, "exposure": EXPOSURE, "gain": GAIN, "brightness": BRIGHTNESS, "block_mode": BLOCK_MODE}
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as f:
            saved = json.load(f)
        for k in st:
            if k in saved and (saved[k] is None or isinstance(saved[k], (bool, int, float))):
                st[k] = saved[k]
        print(f"Belichting geladen uit {os.path.basename(SETTINGS_FILE)}.")
    except FileNotFoundError:
        pass
    except (OSError, ValueError) as e:
        print(f"Let op: {os.path.basename(SETTINGS_FILE)} niet leesbaar ({e}); standaardwaarden gebruikt.")
    if args.exposure is not None:
        st["exposure"], st["auto"] = args.exposure, False
    if args.auto_exposure:
        st["auto"] = True
    if args.gain is not None:
        st["gain"] = args.gain
    if args.brightness is not None:
        st["brightness"] = args.brightness
    st["brightness"] = float(min(3.0, max(1.0, st["brightness"] or 1.0)))
    BLOCK_MODE = int(st["block_mode"]) % len(BLOCK_MODES) if isinstance(st["block_mode"], int) else 0
    st["block_mode"] = BLOCK_MODE
    print(f"Blokken: {BLOCK_MODES[BLOCK_MODE]} (Z = wisselen tussen zwart, wit en beide).")
    return st


def save_exposure(st):
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(st, f, indent=2)
    except OSError as e:
        print(f"Kon {os.path.basename(SETTINGS_FILE)} niet opslaan: {e}")


def describe_exposure(st, reader):
    if st["auto"]:
        return f'belichting automatisch | helderheid x{st["brightness"]:.1f}'.replace(".", ",")
    secs = 2.0 ** st["exposure"] if st["exposure"] <= 0 else None
    txt = f'belichting {st["exposure"]:g}' + (f" (1/{round(1 / secs)} s)" if secs else "")
    if st["gain"] is not None:
        txt += f' | gain {st["gain"]:g}'
    return txt + f' | helderheid x{st["brightness"]:.1f}'.replace(".", ",")


def handle_key(key, st, reader, sensor, state):
    """Keys from the camera window or the game. Returns True to stop."""
    global BLOCK_MODE
    if key in (ord("q"), 27):
        return True
    if key in (ord("b"), ord("B")) and sensor is not None:
        state["reference"] = save_reference(sensor)
    elif key in (ord("u"), ord("U")):
        taught["samples"] = []
        save_taught()
        print("Aangeleerde blokkleur vergeten.")
    elif key in (ord("z"), ord("Z")):
        BLOCK_MODE = (BLOCK_MODE + 1) % len(BLOCK_MODES)
        st["block_mode"] = BLOCK_MODE
        save_exposure(st)
        print(f"Blokken: {BLOCK_MODES[BLOCK_MODE]}  (opgeslagen)")
    elif key in (ord("r"), ord("R")):
        set_field(None, None)
        print("Speelveld vergeten: de bridge zoekt weer in het hele camerabeeld. Kalibreer met K om het opnieuw vast te leggen.")
    elif key in (ord("m"), ord("M")):
        state["measure"] = True  # start or stop the recognition measurement (handled in the main loop)
    elif key in (ord("f"), ord("F")) and sensor is not None:
        path = os.path.join(os.path.dirname(SETTINGS_FILE), time.strftime("camerabeeld_%Y%m%d_%H%M%S.png"))
        print(f"Camerabeeld opgeslagen: {path}" if cv2.imwrite(path, sensor) else "Opslaan mislukt.")
    else:
        handle_exposure_key(key, st, reader)
    return False


def handle_exposure_key(key, st, reader):
    """[ or - = darker, ] or + = lighter (exposure, x2 per step), , and . = fine brightness (10%),
    A = auto on/off, S = driver settings window."""
    changed = False
    if key in (ord("["), ord("-"), ord("]"), ord("="), ord("+")):
        step = -1 if key in (ord("["), ord("-")) else 1
        st["auto"] = False
        st["exposure"] = max(-13, min(0, round(st["exposure"]) + step))
        reader.request(auto=False, exposure=st["exposure"])
        changed = True
    elif key in (ord(","), ord(".")):
        st["brightness"] = round(min(3.0, max(1.0, st["brightness"] + (0.1 if key == ord(".") else -0.1))), 1)
        changed = True
    elif key in (ord("a"), ord("A")):
        st["auto"] = not st["auto"]
        reader.request(auto=st["auto"], **({} if st["auto"] else {"exposure": st["exposure"]}))
        changed = True
    elif key in (ord("s"), ord("S")):
        reader.request(dialog=True)
        print("Instellingenvenster van de webcam geopend (alleen beschikbaar via DirectShow op Windows).")
    if changed:
        save_exposure(st)
        print(f"{describe_exposure(st, reader)}  (opgeslagen)")
    return changed


# ============================================================
# Recognition measurement (key M in the camera window)
# ============================================================
# Lay the blocks on the field (for example one in every corner) and press M. The first MEASURE_FIND_S seconds find
# where the blocks lie; then, for MEASURE_S seconds, every camera frame counts for every block whether it was
# recognised. Progress and result are shown in the Detection Mask window (the result stays until the next
# measurement) and printed in the terminal. "Herkend" is the raw detection of that frame; "in de game" also counts
# the moments the bridge keeps a block that briefly drops out (what the game actually receives).
MEASURE_S = 30.0             # length of the counting part of a measurement (seconds); --measure-seconds
MEASURE_FIND_S = 2.0         # first seconds: find the places where blocks lie (not counted)
MEASURE_BLOCKS = 4           # number of blocks that lie on the field; a block that is never found counts as 0%


def _nl(v):
    return f"{v:.1f}".replace(".", ",")  # Dutch decimal comma


class RecognitionMeter:
    def __init__(self, expected=MEASURE_BLOCKS, seconds=MEASURE_S):
        self.expected = max(1, int(expected))
        self.seconds = max(1.0, float(seconds))
        self.active = False
        self.result = None
        self.refs = []

    def toggle(self, now):
        if self.active:
            self.active = False
            print("Meting herkenning afgebroken.")
            return
        self.active, self.t0, self.refs, self.frames, self.extra, self.find_frames = True, now, [], 0, 0, 0
        self.result = None
        print(f"Meting herkenning gestart: {MEASURE_FIND_S:g} s blokken zoeken, daarna {self.seconds:g} s tellen "
              f"({self.expected} blokken verwacht). Laat de blokken liggen en blijf uit beeld. M = afbreken.")

    @staticmethod
    def _near(x, y, ref):
        return np.hypot(x - ref["x"], y - ref["y"]) <= ref["r"]

    def update(self, objects, blocks, now):
        """Call once per camera frame. Returns the result when the measurement has just finished."""
        if not self.active:
            return None
        found = [o for o in objects if o.get("rect")]
        if now - self.t0 < MEASURE_FIND_S:
            self.find_frames += 1
            for o in found:  # every place where a block lies becomes a block to count
                x, y = o["center"]
                ref = next((r for r in self.refs if self._near(x, y, r)), None)
                if ref is None:
                    self.refs.append({"x": x, "y": y, "r": max(25.0, 0.6 * float(o["rect"][2])), "hit": 0, "game": 0,
                                      "seen": 1})
                else:
                    ref["seen"] += 1
            return None
        if self.frames == 0:
            # only a place where a block was seen in at least half of the search frames is a block (not a flicker)
            self.refs = [r for r in self.refs if r["seen"] >= 0.5 * max(1, self.find_frames)]
        self.frames += 1
        for r in self.refs:
            r["hit"] += any(self._near(o["center"][0], o["center"][1], r) for o in found)
            r["game"] += any(self._near(b["cx"], b["cy"], r) for b in blocks)
        if any(not any(self._near(o["center"][0], o["center"][1], r) for r in self.refs) for o in found):
            self.extra += 1  # something recognised where no block lies
        if now - self.t0 < MEASURE_FIND_S + self.seconds:
            return None
        self.active = False
        n = max(self.expected, len(self.refs))
        f = max(1, self.frames)
        per = [100.0 * r["hit"] / f for r in self.refs] + [0.0] * (n - len(self.refs))
        game = [100.0 * r["game"] / f for r in self.refs] + [0.0] * (n - len(self.refs))
        self.result = {"frames": self.frames, "expected": self.expected, "found": len(self.refs),
                       "per": per, "avg": sum(per) / n, "game_avg": sum(game) / n,
                       "extra": 100.0 * self.extra / f, "time": time.strftime("%d-%m-%Y %H:%M")}
        return self.result

    def draw(self, img, now):
        """Progress during the measurement and the result afterwards, drawn into the Detection Mask preview."""
        if not self.active and self.result is None:
            return
        font, col, panel = cv2.FONT_HERSHEY_SIMPLEX, (255, 200, 0), (45, 30, 25)
        res = self.result
        counting = self.active and now - self.t0 >= MEASURE_FIND_S
        f = max(1, self.frames)
        for i, r in enumerate(self.refs):
            pct = res["per"][i] if not self.active else (100.0 * r["hit"] / f if counting else None)
            pt, rad = _ints(r["x"], r["y"]), int(r["r"])
            cv2.circle(img, pt, rad, col, 3)
            label = f"{i + 1}" + (f": {_nl(pct)}%" if pct is not None else "")
            (tw, th), _ = cv2.getTextSize(label, font, 0.9, 2)
            x, y = max(4, min(img.shape[1] - tw - 12, pt[0] - tw // 2)), max(th + 10, pt[1] - rad - 12)
            cv2.rectangle(img, (x - 6, y - th - 8), (x + tw + 6, y + 8), panel, -1)
            cv2.putText(img, label, (x, y), font, 0.9, col, 2, cv2.LINE_AA)
        if self.active:
            t = now - self.t0
            lines = [("Meting herkenning: " + (f"blokken zoeken ({len(self.refs)} gevonden)" if not counting
                                                else f"tellen {t - MEASURE_FIND_S:.0f} / {self.seconds:g} s")
                      + "   (M = afbreken)", 0.8, col)]
        else:
            blocks = "   ".join(f"Blok {i + 1}: {_nl(v)}%" + (" (niet gevonden)" if i >= res["found"] else "")
                               for i, v in enumerate(res["per"]))
            lines = [(f"Herkenningsmeting   {res['time']}", 0.75, (255, 255, 255)),
                     (f"{self.seconds:g} s, {res['frames']} beelden, {res['found']} van {res['expected']} blokken gevonden, "
                      f"blokken: {BLOCK_MODES[BLOCK_MODE]}", 0.6, (230, 230, 230)),
                     (blocks, 0.7, col),
                     (f"Gemiddeld herkend: {_nl(res['avg'])}%    In de game aanwezig: {_nl(res['game_avg'])}%",
                      0.85, (120, 255, 160)),
                     (f"Iets herkend waar geen blok ligt: in {_nl(res['extra'])}% van de beelden   (M = nieuwe meting)",
                      0.6, (230, 230, 230))]
        pad, gap = 16, 12
        heights = [cv2.getTextSize(t, font, sc, 2)[0][1] for t, sc, _ in lines]
        h = pad * 2 + sum(heights) + gap * (len(lines) - 1)
        w = max(cv2.getTextSize(t, font, sc, 2)[0][0] for t, sc, _ in lines) + pad * 2
        # in the middle of the window: the blocks lie in the corners
        x0, y0 = max(0, (img.shape[1] - w) // 2), max(0, (img.shape[0] - h) // 2)
        cv2.rectangle(img, (x0, y0), (x0 + w, y0 + h), panel, -1)
        cv2.rectangle(img, (x0, y0), (x0 + w, y0 + h), col, 2)
        y = y0 + pad
        for (t, sc, c), th in zip(lines, heights):
            y += th
            cv2.putText(img, t, (x0 + pad, y), font, sc, c, 2, cv2.LINE_AA)
            y += gap


def report_measurement(res, meter):
    """The result in the terminal (the Detection Mask window shows it too)."""
    print(f"Meting herkenning klaar ({res['frames']} beelden in {meter.seconds:g} s):")
    for i, v in enumerate(res["per"]):
        print(f"  blok {i + 1}: {_nl(v)}%" + ("  (niet gevonden bij de start)" if i >= res["found"] else ""))
    print(f"  gemiddeld herkend: {_nl(res['avg'])}%   in de game aanwezig: {_nl(res['game_avg'])}%   "
          f"beelden met iets herkend waar geen blok ligt: {_nl(res['extra'])}%")
    if res["found"] != res["expected"]:
        print(f"  Let op: {res['found']} blokken gevonden, {res['expected']} verwacht "
              f"(instellen met --measure-blocks). Ontbrekende blokken tellen als 0%.")


# ============================================================
# Main loop
# ============================================================
async def main(args):
    print(f"OpenCV {cv2.__version__} | websockets {websockets.__version__} | Python {sys.version.split()[0]}")

    reader = CameraReader(args.camera, FRAME_WIDTH, FRAME_HEIGHT)
    exposure = load_exposure(args)
    reader.request(auto=exposure["auto"], gain=exposure["gain"],
                   **({} if exposure["auto"] else {"exposure": exposure["exposure"]}),
                   **({"dialog": True} if args.camera_settings else {}))
    print(f"Camera {args.camera} openen...")
    if not reader.start():
        print("FOUT:", reader.error)
        reader.stop()
        return 1
    print(f"Camera actief via {reader.backend}, resolutie {reader.size[0]}x{reader.size[1]}.")
    acc = reader.controls.get("accepted", {})
    print(f"Webcam: {describe_exposure(exposure, reader)}; "
          f"gemeld door de webcam: exposure={reader.controls.get('exposure')}, gain={reader.controls.get('gain')}.")
    if not exposure["auto"] and acc.get("exposure") is False:
        print("  Let op: de webcam weigert handmatige belichting via OpenCV. Druk S in het cameravenster voor het\n"
              "  instellingenvenster van de webcam, of verlaag de helderheid van de monitor.")
    print("Toetsen werken in het cameravenster én in de game (behalve S, F en Q: alleen in het cameravenster).\n"
          "Belichting: [ / ] = grote stap donkerder/lichter, , / . = fijn (10%), A = automatisch aan/uit, S = webcaminstellingen.\n"
          "F = camerabeeld opslaan (onbewerkt, voor het afstellen). B = referentie van het lege speelveld vastleggen.\n"
          "Blokkleur aanleren: Shift + klik op een blok in het cameravenster (nog eens onder ander licht mag); U = vergeten.\n"
          "M = herkenning meten (alleen in het cameravenster; resultaat in Detection Mask): leg de blokken neer, druk M en blijf uit beeld.\n"
          "Na het kalibreren (K) zoekt de bridge alleen binnen het speelveld; R = weer het hele camerabeeld.")
    load_taught()
    if (FRAME_WIDTH, FRAME_HEIGHT) != reader.size:
        print("  Let op: de camera levert een andere resolutie dan gevraagd. "
              "MIN_AREA/MAX_AREA en TABLE_CORNERS gelden voor de werkelijke resolutie.")

    mapper = Mapper(TABLE_CORNERS)
    print(f"Oriëntatie: spiegelen links/rechts={'aan' if args.mirror else 'uit'}, "
          f"boven/onder={'aan' if args.flip_y else 'uit'}, "
          f"speelveld={'TABLE_CORNERS' if TABLE_CORNERS else 'volledig camerabeeld'}.")

    try:
        server = await websockets.serve(websocket_handler, HOST, args.port)
    except OSError as e:
        print(f"FOUT: kan WebSocket-server niet starten op {HOST}:{args.port} ({e}).\n"
              "  Draait camera_bridge.py al in een ander venster? Of kies --port.")
        reader.stop()
        return 1

    print(f"WebSocket-server: ws://{HOST}:{args.port}")
    print("Druk op Q of Esc in het cameravenster (of Ctrl+C hier) om te stoppen.")

    preview = not args.no_preview
    if preview:
        cv2.namedWindow(WINDOW_CAMERA, cv2.WINDOW_NORMAL)
        cv2.namedWindow(WINDOW_MASK, cv2.WINDOW_NORMAL)
        cv2.setMouseCallback(WINDOW_CAMERA, on_mouse)

    global CHIP_DETECTION
    if args.no_chips:
        CHIP_DETECTION = False
    print(f"Fiche-detectie: {'aan (rood = stroming wijzigen, groen = splitsen)' if CHIP_DETECTION else 'uit'}.")
    tracker = ChipTracker()
    block_tracker = BlockTracker()
    meter = RecognitionMeter(args.measure_blocks, args.measure_seconds)
    keystate = {"reference": load_reference()}
    load_field()
    sensor = None
    cal_job, cal_ref, cal_prev = None, None, None
    detect_scale, last_chip_t = 1.0, 0.0
    send_interval = 1.0 / SEND_HZ
    last_debug = 0.0
    last_send = 0.0
    last_detected = None
    seq = 0
    fps, fps_t, fps_n = 0.0, time.perf_counter(), 0
    exit_code = 0

    try:
        while True:
            new_seq, frame = await asyncio.to_thread(reader.wait_frame, seq, 1.0)
            if not reader.alive:
                print("FOUT:", reader.error or "camerathread gestopt.")
                exit_code = 1
                break
            # keys pressed in the game window arrive via the WebSocket (also without the camera window)
            while remote_keys:
                k = remote_keys.pop(0)
                print(f"Toets uit de game: {chr(k)}")
                handle_key(k, exposure, reader, sensor, keystate)  # q/Esc are never sent by the game
            if reader.report:
                print(reader.report)
                reader.report = None
            exposure_text["value"] = describe_exposure(exposure, reader)
            while remote_cal:
                req = remote_cal.pop(0)
                if req["cmd"] == "cancel":
                    cal_job, cal_ref, cal_prev = None, None, None
                else:
                    cal_job = {"cmd": req["cmd"], "i": req.get("i"), "t": time.perf_counter(), "seen": [], "why": "",
                               "quad": req.get("quad")}  # edges: the four measured corners (normalized) bound the search area
            if frame is None or new_seq == seq:
                if preview:
                    key = cv2.waitKey(1) & 0xFF
                    if key != 255 and handle_key(key, exposure, reader, sensor, keystate):
                        break
                continue  # no new frame yet
            seq = new_seq
            if args.mirror and args.flip_y:
                frame = cv2.flip(frame, -1)
            elif args.mirror:
                frame = cv2.flip(frame, 1)
            elif args.flip_y:
                frame = cv2.flip(frame, 0)

            # overexposure as delivered by the webcam (before the software brightness, which cannot lose color)
            clipped = np.count_nonzero(frame.max(axis=2) >= 250) / (frame.shape[0] * frame.shape[1])
            sensor = frame  # chips are detected on the unprocessed image: the brightness step must not clip their colors
            if exposure["brightness"] != 1.0:
                frame = cv2.convertScaleAbs(frame, alpha=exposure["brightness"])  # fine brightness adjustment
            frame_h, frame_w = frame.shape[:2]
            rejected = []
            hsv = cv2.cvtColor(sensor, cv2.COLOR_BGR2HSV)
            _last_hsv["img"] = hsv  # click in the camera window: HSV as the chip detection sees it
            area = field_mask(frame.shape)  # after the calibration: only the playing field
            objects, mask = detect_objects(frame, rejected, sensor, keystate["reference"], area)
            chips, chip_masks = [], None
            if cal_job is not None:
                elapsed = time.perf_counter() - cal_job["t"]
                v = hsv[..., 2].astype(np.float32)
                if cal_job["cmd"] == "ref":
                    # darkest value per pixel: correct even if the black screen appears late, and moving
                    # things (people in the game) disappear from it
                    if elapsed >= CAL_SETTLE_S:
                        cal_job["img"] = v if "img" not in cal_job else np.minimum(cal_job["img"], v)
                    if elapsed >= CAL_SETTLE_S + CAL_REF_S:
                        cal_ref, cal_prev = cal_job["img"], None
                        await send_all({"type": "cal", "ref": True})
                        print("Kalibratie: zwart scherm vastgelegd.")
                        cal_job = None
                elif cal_ref is None:
                    await send_all({"type": "cal", "i": cal_job["i"], "ok": False, "reason": "geen referentie"})
                    cal_job = None
                elif cal_job["cmd"] == "edges":
                    # whole field lit: send its outline for the lens correction (wait a bit longer: big screen change)
                    if elapsed >= CAL_SETTLE_S * 2:
                        region = edge_region(cal_job.get("quad"), mapper, frame_w, frame_h)
                        pts, why = measure_field_edges(cal_ref, v, region)
                        if pts is not None:
                            edges = [[round(a, 5) for a in mapper.raw(float(x), float(y), frame_w, frame_h)] for x, y in pts]
                            await send_all({"type": "cal", "i": cal_job["i"], "ok": True, "edges": edges, "fw": frame_w, "fh": frame_h})
                            print(f"Kalibratie: rand van het speelveld gemeten ({len(edges)} punten), beeld: {CAL_EDGE_DEBUG_FILE}")
                            set_field(cv2.convexHull(np.asarray(pts, np.float32)).reshape(-1, 2), (frame_w, frame_h))
                            print("Speelveld vastgelegd: blokken worden nu alleen binnen het speelveld gezocht (R = hele camerabeeld).")
                            cal_job = None
                        elif elapsed >= CAL_POINT_TIMEOUT_S:
                            await send_all({"type": "cal", "i": cal_job["i"], "ok": False, "reason": why})
                            print(f"Kalibratie rand: {why}")
                            cal_job = None
                elif elapsed >= CAL_SETTLE_S:
                    pt, why = measure_marker(cal_ref, v)
                    if pt is not None and cal_prev is not None and np.hypot(pt[0] - cal_prev[0], pt[1] - cal_prev[1]) < CAL_MOVED_PX:
                        pt, why = None, "scherm nog niet ververst"  # still the previous marker (delay)
                    seen = cal_job["seen"]
                    if pt is None:
                        seen.clear()
                        cal_job["why"] = why
                    else:
                        if seen and np.hypot(pt[0] - seen[-1][0], pt[1] - seen[-1][1]) > 2.5:
                            seen.clear()
                        seen.append(pt)
                    if len(seen) >= CAL_STABLE:
                        cx_, cy_ = float(np.mean([q[0] for q in seen])), float(np.mean([q[1] for q in seen]))
                        cal_prev = (cx_, cy_)
                        nx, ny = mapper.raw(cx_, cy_, frame_w, frame_h)
                        await send_all({"type": "cal", "i": cal_job["i"], "ok": True, "nx": round(nx, 5), "ny": round(ny, 5),
                                        "fw": frame_w, "fh": frame_h})  # frame size: the game models the lens with it
                        cal_job = None
                    elif elapsed >= CAL_POINT_TIMEOUT_S:
                        await send_all({"type": "cal", "i": cal_job["i"], "ok": False, "reason": cal_job["why"] or "markering niet stabiel"})
                        print(f"Kalibratie punt {cal_job['i'] + 1}: {cal_job['why'] or 'markering niet stabiel'}")
                        cal_job = None
            if CHIP_DETECTION:
                found, chip_masks = detect_chips(hsv, rejected, sensor, detect_scale)
                now_t = time.perf_counter()
                chips = tracker.update(found, now_t)
                live = [c for c in chips if not c["held"]]
                if live:  # smallest chip in view decides how much the image can be reduced
                    last_chip_t = now_t
                    detect_scale = float(np.clip(DETECT_RADIUS_PX / min(c["r"] for c in live), DETECT_SCALE_MIN, 1.0))
                elif now_t - last_chip_t > 1.0:
                    detect_scale = 1.0  # nothing in view: full resolution, so small chips are found too
            # a white area inside a chip is glare on that chip, not a block
            objects = [o for o in objects if not any(
                np.hypot(o["center"][0] - c["center"][0], o["center"][1] - c["center"][1]) < c["r"] * 1.2 for c in chips)]
            blocks = block_tracker.update(objects, time.perf_counter(), mask, cv2.cvtColor(frame, cv2.COLOR_BGR2HSV))
            payload = build_payload(blocks, mapper, frame_w, frame_h, chips)
            if keystate.pop("measure", False):
                meter.toggle(time.perf_counter())
            measured = meter.update(objects, blocks, time.perf_counter())
            if measured is not None:
                report_measurement(measured, meter)

            if args.debug and time.perf_counter() - last_debug >= 0.5:
                last_debug = time.perf_counter()
                for b in blocks:
                    print(f'[debug] blok #{b["id"]}: pixel=({b["cx"]:.0f},{b["cy"]:.0f}) {b["L"]:.0f}x{b["S"]:.0f}px'
                          f' hoek={b["th"]:.0f} gr{" (vastgehouden)" if b["held"] else ""}')
                if not blocks and not chips:
                    print(f'[debug] geen blok of fiche | genegeerd={len(rejected)}')
                print(f'[debug] {describe_exposure(exposure, reader)} | overbelicht {clipped:.0%} | detectieschaal {detect_scale:.2f}')
                chip_reasons = sorted({r["reason"] for r in rejected if r["reason"].startswith(("rood", "groen"))})
                if chip_reasons and not chips:
                    print("[debug] afgewezen fiche-kandidaten: " + "; ".join(chip_reasons[:5]))
                for c in chips:
                    hd = f' richting={c["heading"]:.0f} gr' if c["heading"] is not None else ''
                    print(f'[debug] fiche #{c["id"]} {c["kind"]}: pixel=({c["center"][0]:.0f},{c["center"][1]:.0f})'
                          f' straal={c["r"]:.0f}px{hd}{" (vastgehouden)" if c["held"] else ""}')

            now = time.perf_counter()
            # Send state changes (which objects are present) immediately, otherwise rate-limited.
            present = tuple(o["id"] for o in payload["objects"])
            if present != last_detected or now - last_send >= send_interval:
                await broadcast(payload)
                last_send = now
                last_detected = present

            fps_n += 1
            if now - fps_t >= 1.0:
                fps, fps_t, fps_n = fps_n / (now - fps_t), now, 0

            if preview:
                if area is not None:  # outside the playing field: dimmed (not searched)
                    frame[area == 0] = (frame[area == 0] * 0.3).astype(np.uint8)
                    cv2.polylines(frame, [np.round(field["poly"]).astype(np.int32).reshape(-1, 1, 2)], True, (255, 200, 0), 2)
                try:
                    draw_preview(frame, objects, payload, mapper, fps, len(clients), rejected)
                    draw_blocks(frame, blocks)
                    draw_chips(frame, chips)
                except (cv2.error, ValueError, OverflowError, TypeError) as e:
                    # the preview is only a debugging aid: detection and the game must keep running
                    if "preview" not in _draw_warned:
                        _draw_warned.add("preview")
                        print(f"Let op: tekenen in het cameravenster mislukt, de herkenning loopt door ({str(e).splitlines()[0]})")
                warn = clipped > CLIPPED_WARN
                cv2.putText(frame, f"{describe_exposure(exposure, reader)} | overbelicht {clipped:.0%}"
                            f"{'  -> druk [ voor minder licht' if warn else ''}",
                            (20, 70), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255) if warn else (0, 255, 0), 2)
                cv2.imshow(WINDOW_CAMERA, frame)
                mask_view = mask_preview(mask, chip_masks)
                try:
                    meter.draw(mask_view, time.perf_counter())  # recognition measurement (key M): progress and result
                except (cv2.error, ValueError, OverflowError, TypeError) as e:
                    if "meter" not in _draw_warned:
                        _draw_warned.add("meter")
                        print(f"Let op: meting tekenen mislukt, de meting loopt door ({str(e).splitlines()[0]})")
                cv2.imshow(WINDOW_MASK, mask_view)
                key = cv2.waitKey(1) & 0xFF
                if window_closed() or (key != 255 and handle_key(key, exposure, reader, sensor, keystate)):
                    break
            else:
                await asyncio.sleep(0)
    finally:
        # Tell browsers cleanly that nothing is detected anymore.
        try:
            await broadcast({"type": "camera", "v": 1, "ts": int(time.time() * 1000),
                             "detected": False, "nx": None, "ny": None, "objects": []})
        except Exception:
            pass
        server.close()
        await server.wait_closed()
        reader.stop()
        if preview:
            cv2.destroyAllWindows()
        print("Camera-server gestopt.")
    return exit_code


def parse_args():
    p = argparse.ArgumentParser(description="People Manager camera bridge")
    p.add_argument("--camera", type=int, default=CAMERA_INDEX, help="camera-index (0, 1, ...)")
    p.add_argument("--port", type=int, default=PORT, help="WebSocket-poort")
    p.add_argument("--mirror", action="store_true", default=MIRROR_X, help="beeld horizontaal spiegelen")
    p.add_argument("--flip-y", action="store_true", default=FLIP_Y, help="beeld verticaal spiegelen")
    p.add_argument("--debug", action="store_true", help="pixel- en genormaliseerde coördinaten in de terminal tonen")
    p.add_argument("--exposure", type=float, default=None,
                   help="handmatige belichting (Windows: -13 = donker .. 0 = licht, standaard -6)")
    p.add_argument("--brightness", type=float, default=None, help="fijne helderheid in software, 1.0 .. 3.0 (standaard 1.4)")
    p.add_argument("--auto-exposure", action="store_true", help="automatische belichting van de webcam gebruiken")
    p.add_argument("--gain", type=float, default=None, help="versterking van de webcam (0 = geen)")
    p.add_argument("--camera-settings", action="store_true", help="instellingenvenster van de webcam openen (Windows)")
    p.add_argument("--no-chips", action="store_true", help="fiche-detectie uitschakelen (alleen het witte testobject)")
    p.add_argument("--measure-blocks", type=int, default=MEASURE_BLOCKS,
                   help=f"aantal blokken bij de herkenningsmeting (toets M, standaard {MEASURE_BLOCKS})")
    p.add_argument("--measure-seconds", type=float, default=MEASURE_S,
                   help=f"duur van de herkenningsmeting in seconden (standaard {MEASURE_S:g})")
    p.add_argument("--no-preview", action="store_true", default=not SHOW_PREVIEW,
                   help="geen OpenCV-vensters tonen")
    return p.parse_args()


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main(parse_args())))
    except KeyboardInterrupt:
        print("Camera-server gestopt.")