"""Build the water's sixteen keyframes for the image water (lib/water/image) from the owner's own pictures.

The owner, 29 Nov 2026: "mimic exactly pixel for pixel, frame for frame,
second for second, the images that I will feed you into this render ... all
16 of them." So every keyframe of the handoff becomes a plate, and the water
between two keyframes is drawn from those two pictures: one picture's shapes
moved onto the next's (a morph) while the water streams along its own lines.

The camera never moved: the ball's centre and the logo's place are the same
in all sixteen (only the ball grows a little, up to 10%, while it thinks), so
every plate shares keyframe 01's square (the listening plate's, +-1.36 R).

  public/water/seq/kf01.webp .. kf16.webp   each keyframe's water on a transparent
                                            square, its generated logo lifted out
                                            (the exact artwork is drawn there)
  public/water/seq/flows.png                how each picture's water streams (along its
                                            own water lines, the brief's tilted vortex
                                            giving the direction) and how one keyframe's
                                            shapes move onto the next's
  lib/water/image/sequence.ts               the keyframes, their seconds, the flows
                                            (generated: do not edit)

Steps per keyframe: place the exact artwork where keyframe 01 has it (one
place for all sixteen); find this picture's own generated logo (the mark and
the wordmark registered separately, with any stroke round them); fill it from
the water round it (calm pictures: a harmonic fill; churning ones: the same,
with the water's fine detail copied in from round about, so the fill streams
like the rest when the water moves); separate the ball from the dark backdrop.

Run from the aibos folder (Python with numpy, scipy, Pillow and torch; several minutes):
  python -I scripts/water_sequence.py ../docs/water-sphere/handoff/animation/keyframes public/water/aibos-logo-original.png [--preview <dir>]
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.signal import fftconvolve

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import water_plate as wp  # noqa: E402  (the listening plate's own helpers)

SIZE = 672                 # each plate, px a side (R is about 247 of them: the talk screen shows R in 180 to 240 px)
SPAN = wp.PLATE_SPAN       # +-1.36 R round the ball, as the listening plate (the pictures end 1.34 R above the ball)
WORDMARK = (7, 1564, 1864, 1954)   # the wordmark alone in the artwork's pixels (below the mark)
NAVY = np.array([3, 18, 29]) / 255.0   # the talk screen's #03121D, for the checks

# (file stem, second, calm). Calm pictures are glass with soft light lines; the rest churn.
KEYS = [
    ('01_00s_listening', 0, True), ('02_03s_listening', 3, True), ('03_05s_gather', 5, True),
    ('04_06s_ridges', 6, True), ('05_07s_detach', 7, False), ('06_08s_thinking', 8, False),
    ('07_10s_thinking', 10, False), ('08_12s_thinking', 12, False), ('09_14s_thinking', 14, False),
    ('10_16s_thinking', 16, False), ('11_18s_thinking', 18, False), ('12_20s_thinking', 20, False),
    ('13_22s_thinking', 22, False), ('14_24s_return', 24, False), ('15_27s_settled', 27, True),
    ('16_30s_listening', 30, True),
]

# Every pair of keyframes the water ever moves between (each stored once; the reverse is its negative).
# The 30 s film runs 1..16 (and 16 back to 1 to loop); the app also enters Thinking from 1 straight to 4,
# loops 6..13 (13 back to 6), leaves from any of 6..13 to 14, settles 15 back to 1, and can turn back.
PAIRS = [(1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (6, 7), (7, 8), (8, 9), (9, 10), (10, 11), (11, 12), (12, 13),
         (13, 14), (14, 15), (15, 16), (16, 1),
         (1, 4), (13, 6), (6, 14), (7, 14), (8, 14), (9, 14), (10, 14), (11, 14), (12, 14), (15, 1), (14, 6), (15, 4)]

HOLE_GROW_CALM = 18   # px: as the listening plate (the picture's logo glows that far into calm water; the engine redraws the glow)
HOLE_GROW_CHURN = 6   # px: churning water keeps its own light right up to the logo

# The brief's tilted vortex (lib/water/config.ts WATER.vortex.axis): velocity = axis x position,
# so at the front the water runs from lower left to upper right, as the pictures' streams do.
VORTEX_AXIS = np.array([-1.0, 1.0, 0.18]) / np.linalg.norm([-1.0, 1.0, 0.18])

FLOW_CELL = 96        # each flow field, texels a side (over the plate's square)
FLOW_STRIDE = 98      # with a one-texel border
FLOW_COLS = 8
MORPH_SCALE = 0.36    # R: the largest morph displacement stored
CALM_STREAM = 0.35    # calm water streams this much of the churning water's speed
SHADE_HALF = 0.75     # R: each keyframe's shading round the logo is kept over +-this square (1 outside)
SHADE_CELL = 160      # its texels a side (about 4 of the picture's px each: the shading is smooth)
SHADE_COLS = 4        # cells in a row of public/water/seq/shade.png (keyframe i in cell i - 1)
SHADE_REACH_PX = 130  # px of the picture: how far from the logo the shading is measured (gone by about 110)


def smoothstep(e0, e1, x):
    return wp.smoothstep(e0, e1, x)


def frame_grid(h: int, w: int, cx: float, cy: float, R: float):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    return xx, yy, np.hypot(xx - cx, yy - cy) / R


# ---------- the logo ----------

def logo_like(img: np.ndarray, box: tuple[int, int, int, int], white_min: float = 0.62) -> np.ndarray:
    """The generated logo's solid parts (pale white, its royal blue, the gold triangle) in box; thin foam opened away."""
    x0, y0, x1, y1 = box
    sub = img[y0:y1, x0:x1]
    r, g, b = sub[..., 0], sub[..., 1], sub[..., 2]
    mx, mn = sub.max(2), sub.min(2)
    white = (mn > white_min) & ((mx - mn) < 0.2)
    white = ndimage.binary_opening(white, iterations=2)
    blue = (b > 0.55) & (b > g + 0.28) & (r < 0.28)
    gold = (r > 0.45) & (r > b + 0.12) & (g > 0.3)
    m = np.zeros(img.shape[:2], bool)
    m[y0:y1, x0:x1] = white | blue | gold
    return m


def register_scaled(mask: np.ndarray, art_alpha: np.ndarray, widths, aspects=(1.0,)) -> dict:
    """Scale and place the artwork where its opaque part best covers mask (overlap, IoU)."""
    ys, xs = np.where(mask)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    pad = 70
    y0p, x0p = max(y0 - pad, 0), max(x0 - pad, 0)
    win = mask[y0p:y1 + pad, x0p:x1 + pad].astype(np.float64)
    art = Image.fromarray((art_alpha * 255).astype(np.uint8))
    best = None
    for wpx in widths:
        for aspect in aspects:
            hpx = wpx * art_alpha.shape[0] / art_alpha.shape[1] * aspect
            a = np.asarray(art.resize((max(int(round(wpx)), 2), max(int(round(hpx)), 2)), Image.LANCZOS)).astype(np.float64) / 255.0
            ab = (a > 0.5).astype(np.float64)
            if ab.shape[0] > win.shape[0] or ab.shape[1] > win.shape[1]:
                continue
            corr = fftconvolve(win, ab[::-1, ::-1], mode='valid')
            k = np.unravel_index(np.argmax(corr), corr.shape)
            inter = corr[k]
            iou = inter / (win.sum() + ab.sum() - inter)
            if best is None or iou > best['iou']:
                best = {'iou': float(iou), 'w': float(a.shape[1]), 'h': float(a.shape[0]),
                        'x': float(x0p + k[1]), 'y': float(y0p + k[0]), 'aspect': float(aspect)}
    return best


def register_coarse_fine(mask: np.ndarray, art_alpha: np.ndarray, w_ref: float, lo: float, hi: float) -> dict:
    coarse = register_scaled(mask, art_alpha, np.arange(w_ref * lo, w_ref * hi + 1, 6.0))
    return register_scaled(mask, art_alpha, np.arange(coarse['w'] - 6, coarse['w'] + 6.5, 1.0), (0.97, 0.985, 1.0, 1.015, 1.03))


def exact_logo(img01: np.ndarray, art: np.ndarray, cx: float, cy: float, R: float):
    """Where the exact artwork sits: registered on keyframe 01's mark, as scripts/water_plate.py places it."""
    h, w, _ = img01.shape
    lock, emb = wp.LOCKUP, wp.EMBLEM
    art_l = art[lock[1]:lock[3], lock[0]:lock[2]]
    art_e = art[emb[1]:emb[3], emb[0]:emb[2]]
    box = (int(cx - 0.62 * R), int(cy - 0.62 * R), int(cx + 0.62 * R), int(cy + 0.62 * R))
    m_img = wp.logo_mask(img01, box)
    rows = m_img.any(1)
    gap = [y for y in range(int(cy + 0.08 * R), int(cy + 0.4 * R)) if not rows[y]][0]
    m_mark = m_img.copy()
    m_mark[gap:] = False
    xs = np.where(m_mark.any(0))[0]
    reg_e = wp.register(m_mark, art_e[..., 3], float(xs.max() - xs.min() + 1))
    sx, sy = reg_e['w'] / art_e.shape[1], reg_e['h'] / art_e.shape[0]
    reg = {'x': reg_e['x'] + (lock[0] - emb[0]) * sx, 'y': reg_e['y'] + (lock[1] - emb[1]) * sy,
           'w': (lock[2] - lock[0]) * sx, 'h': (lock[3] - lock[1]) * sy, 'iou': reg_e['iou']}
    placed = wp.place_art(art_l, reg, (h, w))
    return reg, reg_e, placed


def own_logo(img: np.ndarray, art: np.ndarray, reg_e01: dict, reg01: dict, R: float) -> tuple[np.ndarray, dict]:
    """This picture's own generated logo: its mark and its wordmark, each registered, and any stroke round them."""
    h, w, _ = img.shape
    emb = wp.EMBLEM
    art_e = art[emb[1]:emb[3], emb[0]:emb[2]]
    art_w = art[WORDMARK[1]:WORDMARK[3], WORDMARK[0]:WORDMARK[2]]
    # the mark: round where keyframe 01 has it
    mx0, my0 = int(reg_e01['x']) - 60, int(reg_e01['y']) - 50
    mx1, my1 = int(reg_e01['x'] + reg_e01['w']) + 60, int(reg_e01['y'] + reg_e01['h']) + 30
    mark = logo_like(img, (mx0, my0, mx1, my1))
    reg_m = register_coarse_fine(mark, art_e[..., 3], reg_e01['w'], 0.78, 1.08)
    scale = reg_m['w'] / art_e.shape[1]
    # the wordmark: in the band under this picture's mark
    wy0 = int(reg_m['y'] + reg_m['h']) + 8
    wy1 = int(reg01['y'] + reg01['h']) + 50
    wx0, wx1 = int(reg01['x']) - 70, int(reg01['x'] + reg01['w']) + 70
    word = logo_like(img, (wx0, wy0, wx1, wy1))
    w_ref = (WORDMARK[2] - WORDMARK[0]) * scale
    reg_w = register_coarse_fine(word, art_w[..., 3], w_ref, 0.9, 1.1)
    foot = (wp.place_art(art_e, reg_m, (h, w))[..., 3] > 0.04) | (wp.place_art(art_w, reg_w, (h, w))[..., 3] > 0.04)
    # strokes the registered artwork misses (the generator's own letter shapes): pale, solid, right by the logo
    near = ndimage.binary_dilation(foot, iterations=12)
    strokes = logo_like(img, (wx0, my0, wx1, wy1 + 10), white_min=0.55) & near
    return foot | strokes, {'mark': reg_m, 'word': reg_w}


# ---------- the fill ----------

LUM = np.array([0.2126, 0.7152, 0.0722])


def shading(img: np.ndarray, own: np.ndarray, rr: np.ndarray, edge: float) -> np.ndarray:
    """How the generator lit the water round its logo, as a factor on the light (1 = as the water round
    about): the water's local light over the light it would have without the logo (a smooth membrane from
    SHADE_REACH_PX out). Churning keyframes are darker round the logo, so the logo reads; the factor stays
    with the logo while the water moves (the engine divides it out where water leaves and puts it back
    where water arrives), and dividing it out also lets the fill under the logo be ordinary water."""
    h, w, _ = img.shape
    lum = (img * LUM).sum(2)
    m = ~ndimage.binary_dilation(own, iterations=3) & (rr < 0.95 * edge)
    sig = 12.0
    den = ndimage.gaussian_filter(m.astype(np.float64), sig)
    num = ndimage.gaussian_filter(lum * m, sig)
    k = 4
    hs, ws = h // k, w // k

    def down(a_):
        return a_[:hs * k, :ws * k].reshape(hs, k, ws, k).mean((1, 3))
    lm = down(num) / np.maximum(down(den), 1e-6)
    defined = down(den) > 0.3
    d = ndimage.distance_transform_edt(~own)
    ds = down(d)
    region = ds < SHADE_REACH_PX
    # what the light would be without the logo: a membrane over the region from its edge
    expect = wp.harmonic_fill(lm[..., None], region | ~defined)[..., 0]
    sh = np.where(defined, lm / np.maximum(expect, 1e-4), 1.0)
    sh = wp.harmonic_fill(sh[..., None], ~defined)[..., 0]     # under the logo: continued smoothly
    sh = 1 + (sh - 1) * (1 - wp.smoothstep(SHADE_REACH_PX - 30, SHADE_REACH_PX, ds))
    sh = np.clip(ndimage.gaussian_filter(sh, 0.7), 0.25, 1.98)
    full = ndimage.zoom(sh, (h / hs, w / ws), order=1, mode='nearest', grid_mode=True)
    out = np.ones((h, w))
    out[:full.shape[0], :full.shape[1]] = full[:h, :w]
    return out


def quilt_fill(img: np.ndarray, hole: np.ndarray, rr: np.ndarray, r_edge: float, R: float, seed: int) -> np.ndarray:
    """Fill the hole with the water's own texture: its light and shade from a harmonic fill, its fine
    detail (with its own colours: white crests on blue) quilted in tile by tile from the water round
    about, each tile the one of many whose overlap best continues what is already there (Efros and
    Freeman's image quilting), from the hole's edge inward, so no seam or ghost of the logo shows."""
    h, w, _ = img.shape
    smooth = wp.harmonic_fill(img, hole)
    sig = 12.0
    low = np.stack([ndimage.gaussian_filter(smooth[..., c], sig) for c in range(3)], -1)
    low_l = np.maximum((low * LUM).sum(2), 0.04)
    det = (smooth - low) / low_l[..., None]          # detail relative to the light round it, per colour
    hfl = (det * LUM).sum(2)                         # and its luminance (what tiles are matched on)
    clear = ~ndimage.binary_dilation(hole, iterations=int(2.5 * sig))
    valid = clear & (rr < 0.9 * r_edge)
    T, ST = 40, 20
    ii = np.pad(valid.astype(np.int32), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    full = ii[T:, T:] - ii[:-T, T:] - ii[T:, :-T] + ii[:-T, :-T]
    cand = np.argwhere(full[::2, ::2] == T * T) * 2
    ys, xs = np.where(hole)
    hcy, hcx = ys.mean(), xs.mean()
    near = np.hypot(cand[:, 0] + T / 2 - hcy, cand[:, 1] + T / 2 - hcx) < 0.7 * R
    cand = cand[near]
    rng = np.random.default_rng(seed)
    win1 = np.sin(np.pi * (np.arange(T) + 0.5) / T) ** 2
    win = np.outer(win1, win1)
    acc = np.zeros((h, w, 3))
    w2 = np.zeros((h, w))
    known = ~hole
    cur = hfl.copy()
    dist_in = ndimage.distance_transform_edt(hole)
    tiles = []
    for ty in range(max(int(ys.min()) - T // 2, 0), min(int(ys.max()) + 1, h - T), ST):
        for tx in range(max(int(xs.min()) - T // 2, 0), min(int(xs.max()) + 1, w - T), ST):
            if hole[ty:ty + T, tx:tx + T].any():
                tiles.append((float(dist_in[ty:ty + T, tx:tx + T].max()), ty, tx))
    tiles.sort()
    ar = np.arange(T)
    for _, ty, tx in tiles:
        K = known[ty:ty + T, tx:tx + T]
        Y = cur[ty:ty + T, tx:tx + T]
        pick = cand[rng.choice(len(cand), size=min(1500, len(cand)), replace=False)]
        X = hfl[pick[:, 0][:, None, None] + ar[None, :, None], pick[:, 1][:, None, None] + ar[None, None, :]]
        if K.sum() > 20:
            ssd = ((X - Y[None]) ** 2 * K[None]).sum((1, 2)) / K.sum()
            best = np.argsort(ssd)[:4]
            c = pick[best[rng.integers(len(best))]]
        else:
            c = pick[rng.integers(len(pick))]
        sy, sx = int(c[0]), int(c[1])
        sl = (slice(ty, ty + T), slice(tx, tx + T))
        acc[sl] += win[..., None] * det[sy:sy + T, sx:sx + T]
        w2[sl] += win * win
        est = (acc[sl] * LUM).sum(2) / np.sqrt(np.maximum(w2[sl], 1e-9))
        inh = hole[sl]
        cur[sl] = np.where(inh, est, cur[sl])
        known[sl] = known[sl] | (inh & (w2[sl] > 0.25))
    detail = acc / np.sqrt(np.maximum(w2, 1e-9))[..., None]
    ring = ndimage.binary_dilation(hole, iterations=40) & clear
    ring_sd = float(hfl[ring].std())
    got = hole & (w2 > 1e-4)
    fill_sd = float((detail * LUM).sum(2)[got].std()) if got.any() else ring_sd
    gain = float(np.clip(ring_sd / max(fill_sd, 1e-6), 0.6, 1.25))
    out = smooth.copy()
    out[got] = low[got] + gain * low_l[got][..., None] * detail[got]
    return np.maximum(out, 0)


# ---------- the plate ----------

def ball_edge(img: np.ndarray, cx: float, cy: float, R: float) -> float:
    """Where the ball's light falls halfway to the backdrop (R): 1.0 for the glass, up to about 1.1 churning."""
    h, w, _ = img.shape
    _, _, rr = frame_grid(h, w, cx, cy, R)
    lum = img.mean(2)
    inner = np.median(lum[(rr > 0.75) & (rr < 0.9)])
    bg = np.median(lum[(rr > 1.3) & (rr < 1.34)])
    for a in np.arange(0.9, 1.3, 0.005):
        if np.median(lum[(rr >= a) & (rr < a + 0.01)]) < bg + 0.5 * (inner - bg):
            return float(a)
    return 1.0


def to_square(chan: np.ndarray, cx: float, cy: float, R: float, n: int = SIZE, cval: float = 0.0) -> np.ndarray:
    s = 2 * SPAN * R / n
    gy, gx = np.mgrid[0:n, 0:n].astype(np.float64)
    sx = cx + (gx + 0.5 - n / 2) * s - 0.5
    sy = cy + (gy + 0.5 - n / 2) * s - 0.5
    pre = ndimage.gaussian_filter(chan, 0.45 * s)   # the plate is about half the picture's size: low-pass first
    return ndimage.map_coordinates(pre, [sy, sx], order=3, mode='constant', cval=cval, prefilter=True)


def to_region(chan: np.ndarray, cx: float, cy: float, R: float) -> np.ndarray:
    """chan over +-SHADE_HALF R round the ball's centre, SHADE_CELL texels a side (1 beyond the picture)."""
    n = SHADE_CELL
    s = 2 * SHADE_HALF * R / n
    gy, gx = np.mgrid[0:n, 0:n].astype(np.float64)
    pre = ndimage.gaussian_filter(chan, 0.45 * s)
    return ndimage.map_coordinates(pre, [cy + (gy + 0.5 - n / 2) * s - 0.5, cx + (gx + 0.5 - n / 2) * s - 0.5],
                                   order=1, mode='constant', cval=1.0)


def save_plate(premul: np.ndarray, alpha: np.ndarray, out: str, quality: int, seed: int) -> None:
    a = np.clip(alpha, 0, 1)
    p = np.minimum(np.clip(premul, 0, 1), a[..., None])
    straight = np.where(a[..., None] > 1e-6, p / np.maximum(a[..., None], 1e-6), 0)
    rng = np.random.default_rng(seed)
    a8 = np.clip(np.round((a + (rng.random(a.shape) - 0.5) / 255.0) * 255), 0, 255).astype(np.uint8)
    rgb8 = np.clip(np.round(straight * 255), 0, 255).astype(np.uint8)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray(np.dstack([rgb8, a8]), 'RGBA').save(out, 'WEBP', quality=quality, alpha_quality=100, method=6)


# ---------- the flows ----------

def scene_grid(n: int):
    """Scene coordinates (R, +y up) of the centres of an n x n grid over the plate's square."""
    c = (np.arange(n) + 0.5 - n / 2) * (2 * SPAN / n)
    x, y = np.meshgrid(c, -c)
    return x, y, np.hypot(x, y)


def vortex_velocity(x: np.ndarray, y: np.ndarray, on_rim: bool = False):
    r = np.hypot(x, y)
    if on_rim:
        px, py, pz = x / np.maximum(r, 1e-6), y / np.maximum(r, 1e-6), np.zeros_like(x)
    else:
        rc = np.minimum(r, 1.0)
        k = rc / np.maximum(r, 1e-6)
        px, py, pz = x * k, y * k, np.sqrt(np.maximum(1 - rc * rc, 0))
    a = VORTEX_AXIS
    return a[1] * pz - a[2] * py, a[2] * px - a[0] * pz


def streak_field(lum: np.ndarray, r_edge: float, calm: bool, hole: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
    """How the picture's water streams, on the plate's grid (R/s per unit speed): along its own water lines
    (the structure tensor's long axis) the way the vortex turns, strongest where the lines are clear;
    outside the ball, spray flies out and round."""
    n = lum.shape[0]
    gy_img = ndimage.gaussian_filter(lum, 1.0, order=(1, 0))
    gx = ndimage.gaussian_filter(lum, 1.0, order=(0, 1))
    gy = -gy_img
    so = 6.0
    jxx = ndimage.gaussian_filter(gx * gx, so)
    jxy = ndimage.gaussian_filter(gx * gy, so)
    jyy = ndimage.gaussian_filter(gy * gy, so)
    tr = jxx + jyy
    det = np.sqrt(((jxx - jyy) / 2) ** 2 + jxy ** 2)
    coh = det / np.maximum(tr / 2, 1e-9)
    phi = 0.5 * np.arctan2(2 * jxy, jxx - jyy)      # across the lines (the gradient)
    tx, ty = -np.sin(phi), np.cos(phi)               # along them
    lo, hi = np.percentile(tr, 25), np.percentile(tr, 75)
    texture = smoothstep(lo * 0.5, hi, tr)
    x, y, r = scene_grid(n)
    vx, vy = vortex_velocity(x, y)
    along = tx * vx + ty * vy
    ux, uy = along * tx * coh * texture, along * ty * coh * texture
    m = np.ones_like(lum) if hole is None else 1 - ndimage.binary_dilation(hole, iterations=4).astype(np.float64)
    den = np.maximum(ndimage.gaussian_filter(m, 10.0), 1e-3)
    ux, uy = ndimage.gaussian_filter(ux * m, 10.0) / den, ndimage.gaussian_filter(uy * m, 10.0) / den
    if calm:
        ux, uy = ux * CALM_STREAM, uy * CALM_STREAM
    # spray: out from the ball and round with the vortex
    wx, wy = vortex_velocity(x, y, on_rim=True)
    rx, ry = x / np.maximum(r, 1e-6), y / np.maximum(r, 1e-6)
    tang = wx * -ry + wy * rx
    ox, oy = 0.8 * rx + 0.6 * tang * -ry, 0.8 * ry + 0.6 * tang * rx
    on = np.hypot(ox, oy)
    ox, oy = ox / np.maximum(on, 1e-6), oy / np.maximum(on, 1e-6)
    k = smoothstep(r_edge - 0.04, r_edge + 0.08, r)
    out_speed = 0.0 if calm else 1.0
    return (1 - k) * ux + k * ox * out_speed, (1 - k) * uy + k * oy * out_speed


def to_cell(f: np.ndarray) -> np.ndarray:
    n = f.shape[0]
    k = n // FLOW_CELL
    if k * FLOW_CELL == n:
        return f.reshape(FLOW_CELL, k, FLOW_CELL, k).mean((1, 3))
    return np.asarray(Image.fromarray(f.astype(np.float32), 'F').resize((FLOW_CELL, FLOW_CELL), Image.BOX))


def morph_flow(la: np.ndarray, lb: np.ndarray, weight: np.ndarray, torch) -> tuple[np.ndarray, np.ndarray]:
    """How picture a's shapes move onto picture b's (R, +y up), measured halfway between them:
    a coarse-to-fine optical flow on their local contrast, kept smooth."""
    F_ = torch.nn.functional
    A0 = torch.tensor(la, dtype=torch.float32)[None, None]
    B0 = torch.tensor(lb, dtype=torch.float32)[None, None]
    W0 = torch.tensor(weight, dtype=torch.float32)[None, None]
    flow = torch.zeros(1, 2, 48, 48)
    for s, iters, lam in ((48, 260, 0.6), (96, 200, 0.45), (192, 140, 0.35)):
        A = F_.interpolate(A0, size=(s, s), mode='area')
        B = F_.interpolate(B0, size=(s, s), mode='area')
        W = F_.interpolate(W0, size=(s, s), mode='area')
        flow = F_.interpolate(flow, size=(s, s), mode='bilinear', align_corners=False).detach().clone().requires_grad_(True)
        lin = torch.linspace(-1 + 1 / s, 1 - 1 / s, s)
        gy, gx = torch.meshgrid(lin, lin, indexing='ij')
        base = torch.stack([gx, gy], -1)[None]
        opt = torch.optim.Adam([flow], lr=0.006)
        for _ in range(iters):
            opt.zero_grad()
            f = flow.permute(0, 2, 3, 1)
            aw = F_.grid_sample(A, base - f / 2, mode='bilinear', padding_mode='border', align_corners=False)
            bw = F_.grid_sample(B, base + f / 2, mode='bilinear', padding_mode='border', align_corners=False)
            data = (torch.sqrt((aw - bw) ** 2 + 1e-4) * W).sum() / W.sum()
            dx = (flow[..., :, 1:] - flow[..., :, :-1]) * s
            dy = (flow[..., 1:, :] - flow[..., :-1, :]) * s
            smooth = (dx ** 2).mean() + (dy ** 2).mean()
            loss = data + lam * 0.01 * smooth + 0.02 * (flow ** 2).mean()
            loss.backward()
            opt.step()
    f = flow.detach()[0].numpy()
    # grid units (x right, y down, 2 per square) to R (+y up)
    return f[0] * SPAN, -f[1] * SPAN


def contrast(lum: np.ndarray) -> np.ndarray:
    """Local contrast (the shapes, not the brightness): what the morph matches."""
    base = ndimage.gaussian_filter(lum, 10.0)
    d = lum - base
    sd = np.sqrt(ndimage.gaussian_filter(d * d, 10.0)) + 0.02
    return ndimage.gaussian_filter(d / sd, 1.2)


def encode(v: np.ndarray, scale: float) -> np.ndarray:
    return np.clip(np.round(128 + 127 * np.clip(v / scale, -1, 1)), 0, 255).astype(np.uint8)


# ---------- main ----------

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('keyframes', help='the handoff folder of the sixteen keyframes')
    ap.add_argument('logo')
    ap.add_argument('--out', default='public/water/seq')
    ap.add_argument('--ts', default='lib/water/image/sequence.ts')
    ap.add_argument('--preview', default=None)
    ap.add_argument('--only', default=None, help='comma separated keyframe numbers (checks only)')
    args = ap.parse_args()
    import torch
    torch.set_num_threads(max(1, os.cpu_count() or 1))
    t0 = time.time()

    art = wp.load_rgba(args.logo)
    img01 = wp.load_rgb(os.path.join(args.keyframes, KEYS[0][0] + '.png'))
    h, w, _ = img01.shape
    cx, cy, R, _ = wp.fit_rim(img01)
    print(f'frame: keyframe 01 rim ({cx:.2f}, {cy:.2f}) R {R:.2f} px')
    reg01, reg_e01, placed01 = exact_logo(img01, art, cx, cy, R)
    foot01 = placed01[..., 3] > 0.04
    colour = wp.fit_colour(img01, wp.place_art(art[wp.EMBLEM[1]:wp.EMBLEM[3], wp.EMBLEM[0]:wp.EMBLEM[2]], reg_e01, (h, w)))
    mat, off = np.array(colour['matrix']), np.array(colour['offset'])
    art_rgb = np.clip(placed01[..., :3] @ mat.T + off, 0, 1)
    la = placed01[..., 3:4]
    _, _, rr = frame_grid(h, w, cx, cy, R)
    only = None if not args.only else {int(v) for v in args.only.split(',')}
    if args.preview:
        os.makedirs(args.preview, exist_ok=True)

    metas = []
    lums = {}
    streaks = {}
    holes = {}
    shade_rows = (len(KEYS) + SHADE_COLS - 1) // SHADE_COLS
    shade_atlas = np.full((shade_rows * SHADE_CELL, SHADE_COLS * SHADE_CELL), 128, np.uint8)
    d_exact = ndimage.distance_transform_edt(~foot01)
    dist_plate = to_square(np.minimum(d_exact / R, 1.0), cx, cy, R, cval=1.0)   # R from the exact logo (zones)
    os.makedirs(args.out, exist_ok=True)
    for i, (stem, sec, calm) in enumerate(KEYS, start=1):
        if only and i not in only:
            continue
        img = wp.load_rgb(os.path.join(args.keyframes, stem + '.png'))
        picture = img
        edge = 1.0 if calm else ball_edge(img, cx, cy, R)
        if i == 1:
            own, regs, iou_m, iou_w = foot01, None, 1.0, 1.0
            own = own | wp.logo_mask(img, (int(cx - 0.62 * R), int(cy - 0.62 * R), int(cx + 0.62 * R), int(cy + 0.62 * R)))
        else:
            own, regs = own_logo(img, art, reg_e01, reg01, R)
            iou_m, iou_w = regs['mark']['iou'], regs['word']['iou']
        grow = HOLE_GROW_CALM if calm else HOLE_GROW_CHURN
        hole = ndimage.binary_dilation(foot01 | own, structure=ndimage.generate_binary_structure(2, 1), iterations=grow)
        hole &= rr < 0.8
        if calm:
            water = wp.harmonic_fill(img, hole)
            unlit = water
        else:
            # The generator darkened the churning water round its logo (to about half at the logo, gone
            # by about 110 px) so the logo reads. The plate keeps it (at rest it is the picture); the fill
            # under the logo is made from the water with it divided out, then lit the same way.
            sh = shading(img, own, rr, edge)
            unlit = quilt_fill(img / sh[..., None], hole, rr, edge, R, seed=3000 + i)
            water = np.clip(unlit * sh[..., None], 0, 1)
            cell = np.clip(np.round(to_region(sh, cx, cy, R) * 128), 0, 255).astype(np.uint8)
            r0, c0 = ((i - 1) // SHADE_COLS) * SHADE_CELL, ((i - 1) % SHADE_COLS) * SHADE_CELL
            shade_atlas[r0:r0 + SHADE_CELL, c0:c0 + SHADE_CELL] = cell
        ring = (rr > 1.3) & (rr < 1.34)
        far = np.median(img[ring], axis=0)
        fade = 1 - (smoothstep(*wp.GLOW_FADE, rr) if calm else smoothstep(1.24, 1.34, rr))
        # outside the ball: the picture's light over its own backdrop, as cover and premultiplied colour,
        # so that over that backdrop it is the picture again (the spray of churning water is bright)
        a_out = np.clip((np.clip(water - far, 0, 1) / np.maximum(1 - far, 1e-6)).max(2), 0, 1)
        p_out = np.clip(water - (1 - a_out[..., None]) * far, 0, 1)
        a_out, p_out = a_out * fade, p_out * fade[..., None]
        body = 1 - (smoothstep(*wp.BODY_EDGE, rr) if calm else smoothstep(edge - 0.05, edge + 0.01, rr))
        alpha = body + (1 - body) * a_out
        premul = body[..., None] * water + (1 - body[..., None]) * p_out
        pa = np.clip(to_square(alpha, cx, cy, R), 0, 1)
        pp = np.stack([to_square(premul[..., c], cx, cy, R) for c in range(3)], -1)
        out = os.path.join(args.out, f'kf{i:02d}.webp')
        save_plate(pp, pa, out, quality=88 if calm else 86, seed=9000 + i)
        kb = os.path.getsize(out) // 1024
        # at rest over the talk screen, with the exact logo (and, churning, the shading round it at this
        # keyframe's own strength), against the picture (both at the plate's size)
        comp = np.clip(pp, 0, 1) + (1 - pa[..., None]) * NAVY
        logo_sq = np.stack([to_square(la[..., 0] * art_rgb[..., c], cx, cy, R) for c in range(3)], -1)
        logo_a = np.clip(to_square(la[..., 0], cx, cy, R), 0, 1)
        comp = np.clip(logo_sq, 0, 1) + (1 - logo_a[..., None]) * comp
        orig = np.stack([to_square(picture[..., c], cx, cy, R) for c in range(3)], -1)
        hole_sq = to_square(hole.astype(np.float64), cx, cy, R) > 0.02
        _, _, rq = scene_grid(SIZE)
        keep = (~ndimage.binary_dilation(hole_sq, iterations=2)) & (rq < 1.3)
        err_map = np.abs(comp - np.clip(orig, 0, 1)).max(2)
        err = err_map[keep]
        # where it differs: round the logo, in the ball, at its edge, outside it
        zones = {'logo': keep & (dist_plate < 0.25), 'ball': keep & (dist_plate >= 0.25) & (rq < 0.9 * edge),
                 'edge': keep & (rq >= 0.9 * edge) & (rq < edge + 0.06), 'out': keep & (rq >= edge + 0.06)}
        zone_txt = ' '.join(f'{k} {float(err_map[z].mean()) * 255:.1f}/{float(np.percentile(err_map[z], 99)) * 255:.0f}' for k, z in zones.items() if z.any())
        print(f'kf{i:02d} ({sec:2d} s, {"calm" if calm else "churn"}): edge {edge:.3f} R, logo marks overlap {iou_m:.3f}/{iou_w:.3f}, '
              f'hole {int(hole.sum())} px, plate {kb} KB, rest vs picture outside the logo: mean {err.mean() * 255:.2f}/255, '
              f'99th {np.percentile(err, 99) * 255:.1f}/255 (mean/99th by zone: {zone_txt})  [{time.time() - t0:.0f} s]', flush=True)
        lum = (comp * np.array([0.2126, 0.7152, 0.0722])).sum(2)
        # the logo is not water: its place carries the water round it (for the flows)
        lum_w = (np.clip(pp + (1 - pa[..., None]) * NAVY, 0, 1) * np.array([0.2126, 0.7152, 0.0722])).sum(2)
        lums[i] = lum_w
        holes[i] = hole_sq
        sx_, sy_ = streak_field(lum_w, edge, calm, hole_sq)
        streaks[i] = (to_cell(sx_), to_cell(sy_))
        metas.append({'id': i, 't': sec, 'calm': calm, 'edge': round(edge, 3), 'kb': kb,
                      'mean': round(float(err.mean() * 255), 2), 'p99': round(float(np.percentile(err, 99) * 255), 1)})
        if args.preview:
            sbs = np.concatenate([np.clip(orig, 0, 1), comp], axis=1)
            Image.fromarray((sbs * 255).astype(np.uint8)).save(os.path.join(args.preview, f'rest-{i:02d}.jpg'), quality=90)
            Image.fromarray(np.clip(err_map * keep * 255 * 4, 0, 255).astype(np.uint8)).save(os.path.join(args.preview, f'err-{i:02d}.png'))
            x0, y0, x1, y1 = int(reg01['x']) - 40, int(reg01['y']) - 40, int(reg01['x'] + reg01['w']) + 40, int(reg01['y'] + reg01['h']) + 40
            crop = np.concatenate([picture[y0:y1, x0:x1], water[y0:y1, x0:x1], np.clip(unlit[y0:y1, x0:x1], 0, 1)], axis=1)
            Image.fromarray((np.clip(crop, 0, 1) * 255).astype(np.uint8)).save(os.path.join(args.preview, f'fill-{i:02d}.jpg'), quality=90)

    shade_out = os.path.join(args.out, 'shade.png')
    Image.fromarray(shade_atlas, 'L').save(shade_out, optimize=True)
    print(f'wrote {shade_out}: {shade_atlas.shape[1]} x {shade_atlas.shape[0]}, {os.path.getsize(shade_out) // 1024} KB', flush=True)

    if only:
        print('checks only: no flows or sequence.ts written')
        return 0

    # how one keyframe's shapes move onto the next's
    x, y, r = scene_grid(192)
    weight = 1 - smoothstep(1.12, 1.22, r)
    small = {i: np.asarray(Image.fromarray(lums[i].astype(np.float32), 'F').resize((192, 192), Image.BOX)) for i in lums}
    shapes = {i: contrast(small[i]) for i in small}
    # the fills under the logo are not the pictures' water: the morph is matched on the water round them
    open_ = {i: 1 - np.asarray(Image.fromarray(ndimage.binary_dilation(holes[i], iterations=6).astype(np.float32), 'F').resize((192, 192), Image.BOX)) for i in holes}
    morphs = {}
    for a, b in PAIRS:
        fx, fy = morph_flow(shapes[a], shapes[b], weight * open_[a] * open_[b], torch)
        keep = 1 - smoothstep(1.12, 1.3, r)
        fx, fy = fx * keep, fy * keep
        mag = np.hypot(fx, fy)
        k = np.minimum(1, (MORPH_SCALE * 0.98) / np.maximum(mag, 1e-9))
        fx, fy = fx * k, fy * k
        morphs[(a, b)] = (to_cell(fx), to_cell(fy))
        print(f'morph {a:2d}->{b:2d}: mean {float(np.hypot(fx, fy)[r < 1.1].mean()):.3f} R, max {float(np.hypot(fx, fy).max()):.3f} R  [{time.time() - t0:.0f} s]', flush=True)

    # the atlas: streak fields (one per keyframe), then the morphs (one per pair)
    cells = [streaks[i] for i in range(1, 17)] + [morphs[p] for p in PAIRS]
    scales = [1.0] * 16 + [MORPH_SCALE] * len(PAIRS)
    rows = (len(cells) + FLOW_COLS - 1) // FLOW_COLS
    atlas = np.zeros((rows * FLOW_STRIDE, FLOW_COLS * FLOW_STRIDE, 3), np.uint8)
    atlas[..., :2] = 128
    for k, ((fx, fy), sc) in enumerate(zip(cells, scales)):
        col, row = k % FLOW_COLS, k // FLOW_COLS
        ex = np.pad(encode(fx, sc), 1, mode='edge')
        ey = np.pad(encode(fy, sc), 1, mode='edge')
        atlas[row * FLOW_STRIDE:(row + 1) * FLOW_STRIDE, col * FLOW_STRIDE:(col + 1) * FLOW_STRIDE, 0] = ex
        atlas[row * FLOW_STRIDE:(row + 1) * FLOW_STRIDE, col * FLOW_STRIDE:(col + 1) * FLOW_STRIDE, 1] = ey
    flows_out = os.path.join(args.out, 'flows.png')
    Image.fromarray(atlas, 'RGB').save(flows_out, optimize=True)
    print(f'wrote {flows_out}: {atlas.shape[1]} x {atlas.shape[0]}, {os.path.getsize(flows_out) // 1024} KB')

    stream_max = max(float(np.hypot(*streaks[i]).max()) for i in streaks)
    keyframes = ',\n'.join(
        f"    {{ id: {m['id']}, t: {m['t']}, src: '/water/seq/kf{m['id']:02d}.webp', calm: {str(m['calm']).lower()}, edge: {m['edge']} }}"
        for m in metas)
    morph_map = ', '.join(f"'{a}-{b}': {16 + k}" for k, (a, b) in enumerate(PAIRS))
    ts = f"""// lib/water/image/sequence.ts
// Generated by scripts/water_sequence.py from the owner's sixteen keyframes: do not edit by hand.
// Lengths in R (keyframe 01's ball radius), +y up, round the ball's centre: the same square as PLATE.

export const SEQUENCE = {{
  /** Each keyframe's plate: a square of +-span R round the ball, size px a side (its generated logo lifted out). */
  size: {SIZE},
  span: {SPAN},
  /** The sixteen keyframes: the second each is shown at, glass (calm) or churning, and where its ball's edge is (R). */
  keyframes: [
{keyframes},
  ],
  /**
   * The flows (public/water/seq/flows.png): cells of `cell` texels (one-texel
   * border) in rows of `cols`. Red is x, green y: (byte - 128) / 127 x scale.
   * Cell i - 1 is keyframe i's own streaming (unit speed, scale 1); then one
   * cell per pair, how the first keyframe's shapes move onto the second's (R,
   * scale morphScale), measured halfway; the other way round is its negative.
   */
  /**
   * How each keyframe lit its water round the logo (public/water/seq/shade.png):
   * keyframe i in cell i - 1, `cols` to a row, each cell +-half R round the
   * ball's centre; byte / 128 x the light (1 elsewhere). The churning keyframes
   * are darker round the logo so it reads: where water moves, the engine
   * divides this out where the water came from and applies it where it is.
   */
  shade: {{ src: '/water/seq/shade.png', cell: {SHADE_CELL}, cols: {SHADE_COLS}, half: {SHADE_HALF} }},
  flows: {{
    src: '/water/seq/flows.png',
    size: [{atlas.shape[1]}, {atlas.shape[0]}] as const,
    cell: {FLOW_CELL},
    stride: {FLOW_STRIDE},
    cols: {FLOW_COLS},
    morphScale: {MORPH_SCALE},
    /** The fastest streaming in any keyframe's cell (for the record). */
    streamMax: {round(stream_max, 3)},
    morph: {{ {morph_map} }} as Record<string, number>,
  }},
}} as const;
"""
    os.makedirs(os.path.dirname(args.ts), exist_ok=True)
    with open(args.ts, 'w', encoding='utf-8', newline='\n') as f:
        f.write(ts)
    print(f'wrote {args.ts}  [{time.time() - t0:.0f} s]')
    if args.preview:
        with open(os.path.join(args.preview, 'sequence.json'), 'w') as f:
            json.dump({'frame': [cx, cy, R], 'keyframes': metas}, f, indent=2)
    return 0


if __name__ == '__main__':
    sys.exit(main())
