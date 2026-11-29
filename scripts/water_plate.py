"""Build the Listening plate for the image water (lib/water/image) from the owner's own picture.

The owner, 29 Nov 2026: "Use the actual images themselves that I gave you."
So the Listening water is keyframe 01 of the handoff itself, not a shader's
idea of it. This script turns that picture into the two things the image
water draws:

  public/water/plate/listening.webp   the picture's water, cut out on a
                                      transparent square: the ball opaque,
                                      its glow kept as soft light, and the
                                      picture's own (generated) logo lifted
                                      out, so the exact artwork sits there
  lib/water/image/plate.ts            where the ball, the rim and the logo
                                      are, and the colour the picture gives
                                      the logo (generated: do not edit)

With --detach (keyframe 05), for Speaking:

  public/water/plate/detach.webp      keyframe 05 on the same square (its
                                      fine ridges and spray), logo lifted out
  public/water/plate/beads.webp       its own bubbles, cut out side by side

Steps: fit the rim circle; register the exact artwork onto the picture's
logo (scale and offset by overlap); fit the colour the picture gives each
part of the logo; fill the picture's logo from the water round it (a
harmonic fill: smooth, no seams; the exact logo covers nearly all of it);
separate the ball from the glow round it, so it sits on any dark page.

Run from the aibos folder (Python with numpy, scipy and Pillow; about two minutes):
  python scripts/water_plate.py <keyframe.png> <logo.png> [--detach <keyframe 05.png>] [--preview <dir>]
e.g.
  python scripts/water_plate.py ../docs/water-sphere/handoff/animation/keyframes/01_00s_listening.png public/water/aibos-logo-original.png --detach ../docs/water-sphere/handoff/animation/keyframes/05_07s_detach.png
"""

from __future__ import annotations

import argparse
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage, sparse
from scipy.signal import fftconvolve
from scipy.sparse.linalg import splu

PLATE_SIZE = 1024        # output pixels; R is about 376 of them
PLATE_SPAN = 1.36        # the plate covers +-1.36 R round the centre (the picture ends at 1.34 R above the ball)
GLOW_FADE = (1.16, 1.33)  # the glow fades to nothing before the picture's own edge
BODY_EDGE = (0.992, 1.012)  # the ball's own edge, in R (the rim's light runs to 1.0)
HOLE_GROW = 18  # px (in the picture) the lifted logo's hole reaches past it
LOCKUP = (7, 1, 1865, 1954)  # the artwork's opaque bounds (WATER.logo.lockup in lib/water/config.ts)
EMBLEM = (337, 1, 1656, 1391)  # the mark alone in the artwork's pixels (WATER.logo.emblem in lib/water/config.ts)


def load_rgb(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert('RGB')).astype(np.float64) / 255.0


def load_rgba(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert('RGBA')).astype(np.float64) / 255.0


def circle_fit(p: np.ndarray) -> tuple[float, float, float]:
    a_ = np.c_[2 * p[:, 0], 2 * p[:, 1], np.ones(len(p))]
    b_ = (p ** 2).sum(1)
    c, *_ = np.linalg.lstsq(a_, b_, rcond=None)
    return float(c[0]), float(c[1]), float(np.sqrt(c[2] + c[0] * c[0] + c[1] * c[1]))


def fit_rim(img: np.ndarray, thr: float = 0.18, smooth: float = 0.0, robust: bool = False) -> tuple[float, float, float, float]:
    """The ball's outline: the outermost bright pixel along 720 rays, then a least-squares circle.

    smooth and robust are for pictures with spray past the rim (keyframe 05): the
    light is blurred first (sparse spray falls under the threshold) and points
    the circle does not explain are left out and the circle fitted again.
    """
    h, w, _ = img.shape
    lum = img.mean(axis=2)
    if smooth > 0:
        lum = ndimage.gaussian_filter(lum, smooth)
    cx0, cy0 = w / 2, h / 2
    pts = []
    for a in np.linspace(0, 2 * np.pi, 720, endpoint=False):
        rs = np.arange(int(w * 0.25), int(w * 0.48), 0.5)
        xs = cx0 + rs * np.cos(a)
        ys = cy0 + rs * np.sin(a)
        v = ndimage.map_coordinates(lum, [ys, xs], order=1)
        idx = np.where(v > thr)[0]
        if len(idx):
            # sub-pixel: where the profile crosses the threshold past the last bright sample
            i = idx[-1]
            if i + 1 < len(v):
                f = (v[i] - thr) / max(v[i] - v[i + 1], 1e-6)
                pts.append((xs[i] + f * (xs[i + 1] - xs[i]), ys[i] + f * (ys[i + 1] - ys[i])))
    p = np.array(pts)
    cx, cy, r = circle_fit(p)
    if robust:
        for _ in range(4):
            res = np.abs(np.hypot(p[:, 0] - cx, p[:, 1] - cy) - r)
            keep = res < max(2.0, 3.0 * float(np.median(res)))
            cx, cy, r = circle_fit(p[keep])
        p = p[keep]
    res = np.abs(np.hypot(p[:, 0] - cx, p[:, 1] - cy) - r)
    return float(cx), float(cy), r, float(np.percentile(res, 95))


def logo_mask(img: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray:
    """Where the picture's logo is: its pale white, its blues and the small gold triangle (inside box)."""
    x0, y0, x1, y1 = box
    sub = img[y0:y1, x0:x1]
    r, g, b = sub[..., 0], sub[..., 1], sub[..., 2]
    mx, mn = sub.max(2), sub.min(2)
    white = (mn > 0.55) & ((mx - mn) < 0.25)
    blue = (b > 0.42) & (b > g + 0.2) & (r < 0.35)
    gold = (r > 0.45) & (r > b + 0.12) & (g > 0.3)
    cand = white | blue | gold
    # Bright cores of the water's light pass the white test too: keep only the
    # parts away from the box's edge (the letters, the mark and its pieces).
    lab, n = ndimage.label(cand)
    keep = np.zeros(n + 1, bool)
    for i, sl in enumerate(ndimage.find_objects(lab), start=1):
        if sl is None:
            continue
        ys, xs = sl
        edge = ys.start <= 1 or xs.start <= 1 or ys.stop >= cand.shape[0] - 1 or xs.stop >= cand.shape[1] - 1
        if not edge and (lab[sl] == i).sum() >= 100:      # flecks of light go; the gold triangle (about 300 px) stays
            keep[i] = True
    m = np.zeros(img.shape[:2], bool)
    m[y0:y1, x0:x1] = keep[lab]
    return m


def register(img_mask: np.ndarray, art_alpha: np.ndarray, width_guess: float) -> dict:
    """Scale and place the artwork so its opaque parts best cover the picture's logo (best overlap)."""
    ys, xs = np.where(img_mask)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    pad = 64
    win = img_mask[y0 - pad:y1 + pad, x0 - pad:x1 + pad].astype(np.float64)
    art = Image.fromarray((art_alpha * 255).astype(np.uint8))
    best = None
    for wpx in np.arange(width_guess - 10, width_guess + 10.5, 1.0):
        for aspect in (0.96, 0.97, 0.98, 0.99, 1.0, 1.01):
            hpx = wpx * art_alpha.shape[0] / art_alpha.shape[1] * aspect
            a = np.asarray(art.resize((int(round(wpx)), int(round(hpx))), Image.LANCZOS)).astype(np.float64) / 255.0
            ab = (a > 0.5).astype(np.float64)
            corr = fftconvolve(win, ab[::-1, ::-1], mode='valid')
            k = np.unravel_index(np.argmax(corr), corr.shape)
            inter = corr[k]
            union = win.sum() + ab.sum() - inter
            iou = inter / union
            if best is None or iou > best['iou']:
                best = {'iou': float(iou), 'w': float(a.shape[1]), 'h': float(a.shape[0]),
                        'x': float(x0 - pad + k[1]), 'y': float(y0 - pad + k[0]), 'aspect': float(aspect)}
    return best


def place_art(art: np.ndarray, reg: dict, shape: tuple[int, int]) -> np.ndarray:
    """The artwork (RGBA, straight) resampled into the picture's pixels at the registered place."""
    h, w = shape
    out = np.zeros((h, w, 4))
    a = Image.fromarray((art * 255).astype(np.uint8), 'RGBA').resize((int(reg['w']), int(reg['h'])), Image.LANCZOS)
    a = np.asarray(a).astype(np.float64) / 255.0
    x, y = int(reg['x']), int(reg['y'])
    out[y:y + a.shape[0], x:x + a.shape[1]] = a
    return out


def fit_colour(img: np.ndarray, placed: np.ndarray) -> dict:
    """The colour the picture gives the logo: img = M @ art + o on the artwork's solid pixels."""
    solid = ndimage.binary_erosion(placed[..., 3] > 0.98, iterations=3)
    src = placed[solid][:, :3]
    dst = img[solid]
    a = np.c_[src, np.ones(len(src))]
    full, *_ = np.linalg.lstsq(a, dst, rcond=None)          # 4 x 3
    pred = a @ full
    err = np.abs(pred - dst).mean(0)
    # per part, for the record
    parts = {}
    white = (src.min(1) > 0.9)
    blue = (src[:, 2] > src[:, 0] + 0.3)
    gold = (src[:, 0] > src[:, 2] + 0.2)
    for name, m in (('white', white), ('blue', blue), ('gold', gold)):
        if m.sum():
            parts[name] = {'art': src[m].mean(0).round(4).tolist(), 'picture': dst[m].mean(0).round(4).tolist(), 'n': int(m.sum())}
    return {'matrix': full[:3].T.round(5).tolist(), 'offset': full[3].round(5).tolist(), 'meanError': err.round(4).tolist(), 'parts': parts}


def harmonic_fill(img: np.ndarray, hole: np.ndarray) -> np.ndarray:
    """Fill the hole so every filled pixel is the mean of its four neighbours (Laplace): smooth, seamless."""
    h, w = hole.shape
    idx = -np.ones((h, w), np.int64)
    ys, xs = np.where(hole)
    n = len(ys)
    me = np.arange(n)
    idx[ys, xs] = me
    rows, cols, vals = [me], [me], [np.full(n, 4.0)]
    rhs = np.zeros((n, img.shape[2]))
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        yy = np.clip(ys + dy, 0, h - 1)
        xx = np.clip(xs + dx, 0, w - 1)
        j = idx[yy, xx]
        inside = j >= 0
        rows.append(me[inside]); cols.append(j[inside]); vals.append(np.full(int(inside.sum()), -1.0))
        np.add.at(rhs, me[~inside], img[yy[~inside], xx[~inside]])
    a = sparse.csc_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n))
    sol = splu(a).solve(rhs)
    out = img.copy()
    out[ys, xs] = sol
    return out


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def to_plate(premul: np.ndarray, alpha: np.ndarray, cx: float, cy: float, R: float, out: str,
             quality: int = 94, seed: int = 29112026) -> None:
    """Resample a picture's light (premultiplied) and alpha into the plate's square round its ball and save it."""
    def resample(chan: np.ndarray) -> np.ndarray:
        n = PLATE_SIZE
        s = 2 * PLATE_SPAN * R / n
        gy, gx = np.mgrid[0:n, 0:n].astype(np.float64)
        sx = cx + (gx + 0.5 - n / 2) * s - 0.5
        sy = cy + (gy + 0.5 - n / 2) * s - 0.5
        return ndimage.map_coordinates(chan, [sy, sx], order=3, mode='constant', cval=0.0, prefilter=True)

    # a little smoothing first (the plate is 0.85x the picture), then cubic sampling
    pre_s = 0.35
    out_p = np.stack([resample(ndimage.gaussian_filter(premul[..., c], pre_s)) for c in range(3)], -1)
    out_a = resample(ndimage.gaussian_filter(alpha, pre_s))
    out_a = np.clip(out_a, 0, 1)
    out_p = np.clip(out_p, 0, 1)
    out_p = np.minimum(out_p, out_a[..., None])
    straight = np.where(out_a[..., None] > 1e-6, out_p / np.maximum(out_a[..., None], 1e-6), 0)
    # light dither so the faint glow never bands
    rng = np.random.default_rng(seed)
    dither = (rng.random(out_a.shape) - 0.5) / 255.0
    a8 = np.clip(np.round((out_a + dither) * 255), 0, 255).astype(np.uint8)
    rgb8 = np.clip(np.round(straight * 255), 0, 255).astype(np.uint8)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray(np.dstack([rgb8, a8]), 'RGBA').save(out, 'WEBP', quality=quality, alpha_quality=100, method=6)
    print(f'wrote {out}: {os.path.getsize(out) // 1024} KB')


# Keyframe 05 (detach): the same ball with fine wet ridges and spray. Speaking
# borrows its ridges where the voice ruffles the water and its spray where the
# water spills; its beads are the drops that fly.
SPRAY_FADE = (1.27, 1.35)  # its spray and beads are kept almost to the plate's edge
DETACH_HOLE_GROW = 6  # px past its own logo (and the exact logo's place) that is filled
BEAD_CELL = 56  # px a side for each bead in the atlas, at the picture's own scale
BEADS_MAX = 12


def find_beads(img: np.ndarray, cx: float, cy: float, R: float, far: np.ndarray) -> list[dict]:
    """Round, separate drops in the air round the ball (the picture's own beads), largest first."""
    h, w, _ = img.shape
    light = np.clip(img - far, 0, 1).max(2)
    yy, xx = np.mgrid[0:h, 0:w]
    rr = np.hypot(xx - cx, yy - cy) / R
    cand = (light > 0.08) & (rr > 1.05) & (rr < 1.33)
    # a bubble is a bright ring (its shadow side faint): close it, then fill it
    solid = ndimage.binary_fill_holes(ndimage.binary_closing(cand, iterations=2))
    lab, _ = ndimage.label(solid)
    found = []
    for i, sl in enumerate(ndimage.find_objects(lab), start=1):
        if sl is None:
            continue
        ys, xs = sl
        hh, ww = ys.stop - ys.start, xs.stop - xs.start
        d = max(hh, ww)
        if d < 8 or d > BEAD_CELL - 8 or min(hh, ww) / d < 0.8:
            continue
        comp = lab[sl] == i
        if comp.sum() / (np.pi * d * d / 4) < 0.45:
            continue
        cyb, cxb = ndimage.center_of_mass(comp)
        bx, by = xs.start + cxb, ys.start + cyb
        # clean: nothing else inside the round window the bead is cut out with
        m = int(d / 2) + 6
        y0, y1, x0, x1 = max(int(by) - m, 0), min(int(by) + m + 1, h), max(int(bx) - m, 0), min(int(bx) + m + 1, w)
        win = lab[y0:y1, x0:x1]
        wy, wx = np.mgrid[y0:y1, x0:x1]
        inwin = np.hypot(wx - bx, wy - by) < d / 2 + 5
        if (((win != 0) & (win != i)) & inwin).sum() > 3:
            continue
        found.append({'x': float(bx), 'y': float(by), 'd': float(d)})
    found.sort(key=lambda b: -b['d'])
    return found[:BEADS_MAX]


def bead_atlas(img: np.ndarray, far: np.ndarray, beads: list[dict], R: float) -> tuple[np.ndarray, list[list[float]]]:
    """The beads side by side as light on transparent (RGBA, straight), and each one's cell."""
    n, cell = len(beads), BEAD_CELL
    atlas = np.zeros((cell, cell * n, 4))
    cells = []
    light_img = [np.clip(img[..., c] - far[c], 0, 1) for c in range(3)]
    for k, b in enumerate(beads):
        scale = min(1.0, (cell - 10) / b['d'])
        gy, gx = np.mgrid[0:cell, 0:cell].astype(np.float64)
        sx = b['x'] + (gx + 0.5 - cell / 2) / scale
        sy = b['y'] + (gy + 0.5 - cell / 2) / scale
        light = np.stack([ndimage.map_coordinates(light_img[c], [sy, sx], order=3, mode='constant') for c in range(3)], -1)
        rad = np.hypot(gx + 0.5 - cell / 2, gy + 0.5 - cell / 2) / scale
        light = np.clip(light, 0, 1) * (1 - smoothstep(b['d'] / 2 + 1.5, b['d'] / 2 + 4.0, rad))[..., None]
        atlas[:, k * cell:(k + 1) * cell, :3] = light
        atlas[:, k * cell:(k + 1) * cell, 3] = light.max(2)
        cells.append([round(k / n, 6), 0.0, round((k + 1) / n, 6), 1.0,
                      round(b['d'] / 2 * scale / (cell / 2), 4), round(b['d'] / 2 / R, 5)])
    return atlas, cells


def build_detach(path: str, placed01_alpha: np.ndarray, c01: tuple[float, float], R01: float,
                 out: str, beads_out: str, preview: str | None) -> dict:
    img = load_rgb(path)
    h, w, _ = img.shape
    # The generator kept the camera: keyframe 01's rim circle sits on this ball's
    # body edge (checked by eye; a fit of its own is pulled out by the spray), so
    # the two pictures share one frame.
    cx, cy, R = c01[0], c01[1], R01
    fx, fy, fR, p95 = fit_rim(img, smooth=3.0, robust=True)
    print(f'detach: own rim fit ({fx:.1f}, {fy:.1f}) R {fR:.1f} px with spray in it (95% within {p95:.1f} px); keyframe 01 rim used')
    # the exact logo's place, carried over from keyframe 01 by the two rims, and this picture's own logo near it
    s = R / R01
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    foot = ndimage.map_coordinates(placed01_alpha, [c01[1] + (yy - cy) / s, c01[0] + (xx - cx) / s], order=1) > 0.04
    near = ndimage.binary_dilation(foot, iterations=14)
    ys, xs = np.where(near)
    box = (int(xs.min()) - 40, int(ys.min()) - 40, int(xs.max()) + 41, int(ys.max()) + 41)
    # its own logo: every logo-like piece that reaches the artwork's place (whole pieces: the
    # generator set its letters a little apart from the artwork's), and any near-white stroke round it
    m5 = logo_mask(img, box)
    lab5, _ = ndimage.label(m5)
    ids = np.unique(lab5[near])
    own = np.isin(lab5, ids[ids > 0])
    x0, y0, x1, y1 = box
    sub = img[y0:y1, x0:x1]
    white = np.zeros(img.shape[:2], bool)
    white[y0:y1, x0:x1] = (sub.min(2) > 0.6) & ((sub.max(2) - sub.min(2)) < 0.22)
    own |= white & ndimage.binary_dilation(near, iterations=30)
    cross = ndimage.generate_binary_structure(2, 1)
    hole = ndimage.binary_dilation(foot | own, structure=cross, iterations=DETACH_HOLE_GROW)
    rr = np.hypot(xx - cx, yy - cy) / R
    hole &= rr < 0.75
    print(f'detach: filling {int(hole.sum())} px under its logo ({int(own.sum())} px of its own logo found)')
    water = harmonic_fill(img, hole)
    ring = (rr > 1.3) & (rr < 1.34)
    far = np.median(img[ring], axis=0)
    light = np.clip(water - far, 0, 1) * (1 - smoothstep(SPRAY_FADE[0], SPRAY_FADE[1], rr))[..., None]
    body = 1 - smoothstep(BODY_EDGE[0], BODY_EDGE[1], rr)
    alpha = body + (1 - body) * light.max(2)
    premul = body[..., None] * water + (1 - body[..., None]) * light
    to_plate(premul, alpha, cx, cy, R, out, quality=90, seed=7112026)

    beads = find_beads(img, cx, cy, R, far)
    atlas, cells = bead_atlas(img, far, beads, R)
    a = atlas[..., 3:4]
    straight = np.where(a > 1e-6, atlas[..., :3] / np.maximum(a, 1e-6), 0)
    rgba8 = np.clip(np.round(np.dstack([straight, a]) * 255), 0, 255).astype(np.uint8)
    Image.fromarray(rgba8, 'RGBA').save(beads_out, 'WEBP', lossless=True, method=6)
    print(f"beads: {len(beads)} ({', '.join(str(int(b['d'])) for b in beads)} px across); wrote {beads_out}: {os.path.getsize(beads_out) // 1024} KB")

    if preview:
        Image.fromarray((np.clip(water, 0, 1) * 255).astype(np.uint8)).save(os.path.join(preview, 'detach-no-logo.png'))
        big = Image.fromarray((np.clip(atlas[..., :3] + (1 - a) * np.array([3, 18, 29]) / 255.0, 0, 1) * 255).astype(np.uint8))
        big.resize((big.width * 4, big.height * 4), Image.NEAREST).save(os.path.join(preview, 'beads.png'))
    return {'source': os.path.basename(path), 'rimPx': [round(cx, 2), round(cy, 2), round(R, 2), round(p95, 2)],
            'cells': cells, 'beadsSize': [atlas.shape[1], atlas.shape[0]]}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('keyframe')
    ap.add_argument('logo')
    ap.add_argument('--preview', default=None, help='a folder for check pictures')
    ap.add_argument('--out', default='public/water/plate/listening.webp')
    ap.add_argument('--ts', default='lib/water/image/plate.ts')
    ap.add_argument('--detach', default=None, help="keyframe 05 (detach): its ridges, spray and beads for speaking")
    ap.add_argument('--detach-out', default='public/water/plate/detach.webp')
    ap.add_argument('--beads-out', default='public/water/plate/beads.webp')
    args = ap.parse_args()

    img = load_rgb(args.keyframe)
    art = load_rgba(args.logo)
    h, w, _ = img.shape
    cx, cy, R, rim_p95 = fit_rim(img)
    print(f'rim: centre ({cx:.2f}, {cy:.2f}) px, R {R:.2f} px, 95% of rim points within {rim_p95:.2f} px')

    # the artwork's opaque bounds (the same numbers lib/water/config.ts holds)
    lock = LOCKUP
    art_l = art[lock[1]:lock[3], lock[0]:lock[2]]
    art_e = art[EMBLEM[1]:EMBLEM[3], EMBLEM[0]:EMBLEM[2]]

    box = (int(cx - 0.62 * R), int(cy - 0.62 * R), int(cx + 0.62 * R), int(cy + 0.62 * R))
    m_img = logo_mask(img, box)
    # The picture's generator drew the mark true but set the wordmark higher and
    # tighter than the artwork, so the artwork is placed by the mark alone (rows
    # above the empty band between mark and wordmark) and keeps its own wordmark.
    rows = m_img.any(1)
    band = [y for y in range(int(cy + 0.08 * R), int(cy + 0.4 * R)) if not rows[y]]
    gap = band[0]
    m_mark = m_img.copy()
    m_mark[gap:] = False
    xs = np.where(m_mark.any(0))[0]
    reg_e = register(m_mark, art_e[..., 3], float(xs.max() - xs.min() + 1))
    sx = reg_e['w'] / art_e.shape[1]
    sy = reg_e['h'] / art_e.shape[0]
    reg = {'x': reg_e['x'] + (lock[0] - EMBLEM[0]) * sx, 'y': reg_e['y'] + (lock[1] - EMBLEM[1]) * sy,
           'w': (lock[2] - lock[0]) * sx, 'h': (lock[3] - lock[1]) * sy, 'iou': reg_e['iou']}
    print(f"mark: {reg_e['w']:.0f} x {reg_e['h']:.0f} px at ({reg_e['x']:.0f}, {reg_e['y']:.0f}), overlap (IoU) {reg_e['iou']:.3f}; "
          f"wordmark band starts at y {gap}")
    print(f"lockup placed: {reg['w']:.1f} x {reg['h']:.1f} px at ({reg['x']:.1f}, {reg['y']:.1f})")
    placed = place_art(art_l, reg, (h, w))
    placed_mark = place_art(art_e, reg_e, (h, w))
    colour = fit_colour(img, placed_mark)
    print('logo colour:', json.dumps(colour))

    # lift the picture's own logo out: everything logo-like near it, and the artwork's place, a little wider
    # 18 px past it: the picture's logo glows into the water for about that far; the image water
    # draws that glow with the exact logo instead (it moves with the logo, not the water)
    hole = ndimage.binary_dilation(m_img | (placed[..., 3] > 0.04), structure=ndimage.generate_binary_structure(2, 1), iterations=HOLE_GROW)
    hole &= np.hypot(*np.mgrid[0:h, 0:w][::-1] - np.array([cx, cy])[:, None, None]) < 0.75 * R
    print(f'filling {int(hole.sum())} px under the logo')
    water = harmonic_fill(img, hole)

    # ball and glow
    yy, xx = np.mgrid[0:h, 0:w]
    rr = np.hypot(xx - cx, yy - cy) / R
    ring = (rr > 1.29) & (rr < 1.33)
    far = np.median(img[ring], axis=0)
    print('backdrop round the glow:', '#%02x%02x%02x' % tuple(int(round(v * 255)) for v in far))
    glow = np.clip(water - far, 0, 1) * (1 - smoothstep(GLOW_FADE[0], GLOW_FADE[1], rr))[..., None]
    body = 1 - smoothstep(BODY_EDGE[0], BODY_EDGE[1], rr)
    glow_a = glow.max(axis=2)
    alpha = body + (1 - body) * glow_a
    premul = body[..., None] * water + (1 - body[..., None]) * glow

    # into the plate's square: +-PLATE_SPAN R round the centre, PLATE_SIZE px
    to_plate(premul, alpha, cx, cy, R, args.out)
    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
    det = build_detach(args.detach, placed[..., 3], (cx, cy), R, args.detach_out, args.beads_out, args.preview) if args.detach else None

    # placement, in R round the ball's centre, +y up (the scene's units)
    lx = (reg['x'] + reg['w'] / 2 - cx) / R
    ly = -(reg['y'] + reg['h'] / 2 - cy) / R
    hw = reg['w'] / 2 / R
    hh = reg['h'] / 2 / R
    mx_ = (reg_e['x'] + reg_e['w'] / 2 - cx) / R
    my_ = -(reg_e['y'] + reg_e['h'] / 2 - cy) / R
    meta = {
        'source': os.path.basename(args.keyframe),
        'rim': {'centrePx': [round(cx, 2), round(cy, 2)], 'radiusPx': round(R, 2), 'p95Px': round(rim_p95, 2), 'picture': [w, h]},
        'plate': {'size': PLATE_SIZE, 'span': PLATE_SPAN},
        'logo': {'centre': [round(lx, 5), round(ly, 5)], 'half': [round(hw, 5), round(hh, 5)], 'uv': [lock[0] / art.shape[1], lock[1] / art.shape[0], lock[2] / art.shape[1], lock[3] / art.shape[0]], 'iou': round(reg['iou'], 4)},
        'colour': colour,
        'backdrop': [round(float(v), 5) for v in far],
    }
    ts = f"""// lib/water/image/plate.ts
// Generated by scripts/water_plate.py from the owner's {meta['source']}: do not edit by hand.
// Lengths in R (the ball's radius in the picture), +y up, round the ball's centre.

export const PLATE = {{
  /** The plate (public/water/plate/listening.webp): a square of +-span R round the ball, size px a side. */
  src: '/water/plate/listening.webp',
  size: {PLATE_SIZE},
  span: {PLATE_SPAN},
  /** Where the picture's own logo sat (the exact artwork is drawn there, the picture's lifted out). */
  logo: {{
    centre: [{meta['logo']['centre'][0]}, {meta['logo']['centre'][1]}] as const,
    half: [{meta['logo']['half'][0]}, {meta['logo']['half'][1]}] as const,
    /** The artwork's opaque bounds as UV (the lockup in lib/water/config.ts). */
    uv: [{lock[0]} / {art.shape[1]}, {lock[1]} / {art.shape[0]}, {lock[2]} / {art.shape[1]}, {lock[3]} / {art.shape[0]}] as const,
    /** How well the artwork's mark covers the picture's mark (intersection over union). */
    overlap: {meta['logo']['iou']},
  }},
  /** The mark alone where the picture drew it (for the record; small sizes centre it, as lib/water does). */
  mark: {{
    centre: [{round(mx_, 5)}, {round(my_, 5)}] as const,
    half: [{round(reg_e['w'] / 2 / R, 5)}, {round(reg_e['h'] / 2 / R, 5)}] as const,
  }},
  /** The colour the picture gives the logo: picture = matrix x artwork + offset (sRGB, rows r, g, b). */
  logoColour: {{
    matrix: {json.dumps(colour['matrix'])},
    offset: {json.dumps(colour['offset'])},
  }},
  /** The picture's backdrop just past its glow (sRGB 0..1). */
  backdrop: {json.dumps(meta['backdrop'])},
""" + ('' if det is None else f"""  /**
   * The owner's {det['source']} on the same square, lined up by its rim: the
   * same ball with fine wet ridges and spray (its logo lifted out too).
   * Speaking takes its ridges where the voice ruffles the water and its spray
   * where the water spills.
   */
  detach: {{ src: '/water/plate/detach.webp' }},
  /**
   * Beads cut from {det['source']}: the drops that spill. Each cell: u0, v0,
   * u1, v1, the bead's radius as a share of the cell's half size, and its
   * radius in the picture (R).
   */
  beads: {{
    src: '/water/plate/beads.webp',
    size: {json.dumps(det['beadsSize'])} as const,
    cells: {json.dumps(det['cells'])} as const,
  }},
""") + """} as const;
"""
    os.makedirs(os.path.dirname(args.ts), exist_ok=True)
    with open(args.ts, 'w', encoding='utf-8', newline='\n') as f:
        f.write(ts)
    print(f'wrote {args.ts}')

    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
        # what the image water shows at rest: plate over the page navy, the exact logo in the picture's colour
        navy = np.array([3, 18, 29]) / 255.0
        comp = premul + (1 - alpha[..., None]) * navy
        mat = np.array(colour['matrix']); off = np.array(colour['offset'])
        art_rgb = placed[..., :3] @ mat.T + off
        la = placed[..., 3:4]
        comp = la * np.clip(art_rgb, 0, 1) + (1 - la) * comp
        orig = img
        diff = np.abs(comp - orig).max(2)
        outside = ~ndimage.binary_dilation(hole, iterations=2)
        print(f'rest vs the picture, outside the logo: mean {diff[outside & (rr < 1.0)].mean() * 255:.2f}/255, '
              f'99th pct {np.percentile(diff[outside & (rr < 1.0)], 99) * 255:.2f}/255 (inside the ball)')
        Image.fromarray((np.clip(comp, 0, 1) * 255).astype(np.uint8)).save(os.path.join(args.preview, 'rest-composite.png'))
        Image.fromarray((np.clip(water, 0, 1) * 255).astype(np.uint8)).save(os.path.join(args.preview, 'water-no-logo.png'))
        sbs = np.concatenate([orig, comp], axis=1)
        Image.fromarray((np.clip(sbs, 0, 1) * 255).astype(np.uint8)).resize((1254, 627), Image.LANCZOS).save(os.path.join(args.preview, 'picture-vs-rest.jpg'), quality=90)
        with open(os.path.join(args.preview, 'plate.json'), 'w') as f:
            json.dump(meta, f, indent=2)
    return 0


if __name__ == '__main__':
    sys.exit(main())
