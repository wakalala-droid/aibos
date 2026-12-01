"""Build the churning water's material for the 3D water ball (lib/water/image) from the owner's pictures.

The owner, 29 Nov 2026, after the keyframe sequence: "It's actually supposed to be a 3D ... render of
water ... Use the very same textures from the images ... Make it as raspy as images." So Thinking is a
real ball turning in 3D, and what it is made of is the pictures' own water: four of the six raspiest
churning keyframes (11, 12, 13, 14, 06 and 10; 07 to 09 are glassy, their mirror-like reflections belong
to the camera, not the water), each where it faced the viewer, round the ball in turn: 11 first, the
other three picked and ordered so the water carries on where one meets the next. At its turn each fills
the middle 71% of the ball's width, so then the ball is that picture. The churning ball is a
little larger than keyframe 01's and a little lower (measured from the pictures' own edges): the ball
swells to it as Thinking comes in.

The ball turns about the axis the pictures' bright bands run round (fitted to their ridges), so their
water streams along the bands as it does in the pictures. Round that axis each picture is unrolled
(azimuth across, latitude down), where its strands run along the rows. Each picture keeps its own fine
water outright over its quarter of the turn: no two pictures' strands are ever blended (blending crossed
them into a net); where one gives way to the next the seam is cut where the two are most alike (through
the dark gaps between strands), and only their broad light and shade (over 2 degrees) cross over, across
20 degrees. Under each picture's logo its broad light and shade are carried across from either side
along the strands, and fine water is quilted in over them from tiles of all six pictures' own fine
water, each as lively as the water round about and cut in along its own least visible seam (Efros and
Freeman), so it stays as raspy.

The pictures' colour is one scale from navy through blue and cyan to white, set by brightness alone (it
gives them to 1 to 4 % of their range), so the material is one number: the picture's brightness over
the light it was seen in (as a logarithm). That light (the bright rim, the dark pool round the logo, the
soft fall-off) is the same in all of them, since the camera and the lights never moved: their median,
blurred. It stays with the viewer while the material turns with the water, and the colour scale turns
brightness back into the pictures' colour, so water carried into dimmer light stays blue, never grey.

  public/water/churn/material.webp   the material: a cube map (faces +X -X +Y over -Y +Z -Z), grey,
                                     matRange[0] (black) to matRange[1] (white)
  public/water/churn/light.png       the light (+-LIGHT_SPAN R round the ball), grey, lightRange
  public/water/churn/rims.webp       each picture's rim (its lips, strands and beads), unrolled round
                                     the ball (x: angle, y: radius), one band per picture
  lib/water/image/churn.ts           where everything is, and the colour scale (generated: do not edit)

Run from the aibos folder (numpy, scipy, Pillow; about eight minutes, four once --cache holds the logos):
  python -I scripts/water_material.py ../docs/water-sphere/handoff/animation/keyframes public/water/aibos-logo-original.png [--preview <dir>] [--cache <file.npz>]
"""

from __future__ import annotations

import argparse
import itertools
import json
import os
import sys
import time

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import water_plate as wp  # noqa: E402
import water_logo as wl  # noqa: E402

CHURN = {6: '06_08s_thinking', 7: '07_10s_thinking', 8: '08_12s_thinking', 9: '09_14s_thinking',
         10: '10_16s_thinking', 11: '11_18s_thinking', 12: '12_20s_thinking', 13: '13_22s_thinking',
         14: '14_24s_return'}
# The raspy churning pictures (07 to 09 are glassy). The light, the colour, the ball and the axis come from
# all six; the ball is made of N_PICK of them, picked and ordered so their water carries on where they meet.
CAND = [11, 12, 13, 14, 6, 10]
FIRST = 11            # faces the viewer at turn 0: the Thinking still
N_PICK = 4            # each keeps a quarter of the turn: at its turn it fills the middle 71% of the ball's width
FACE = 768            # cube face texels a side (at a face's middle about 0.12 deg each; the pictures' 0.13)
DEG = 0.1             # the unrolled pictures' texels, degrees of azimuth and of latitude
PSI_MAX = 60.0        # degrees either side of the front each picture is unrolled over
LIGHT_N = 256
LIGHT_SPAN = 1.2      # R: the light covers the churning ball (larger than keyframe 01's) and its rim
LIGHT_SIGMA = 24.0    # px of the picture: the light is smoother than the water's smallest bands
Y_FLOOR = 0.004       # the darkest brightness the material holds
HOLE_GROW = 10        # px round each picture's own logo that is not water
RIDGE_SIGMA = 14.0    # px: the scale of the bright bands the axis is fitted to
SEAM_BAND = 8.0       # degrees either side of half way between two pictures the seam may wander
LOW_SIGMA = 20.0      # texels (2 deg): the broad light and shade, apart from the fine water
LOW_BLEND = 10.0      # degrees either side of half way the broad light crosses from one picture to the next
ACT_WEIGHT = 4.0      # quilting: how much a tile's liveliness must match the water round about
TILE_W, TILE_H, LAP_W, LAP_H = 64, 40, 16, 10   # quilting: tiles long along the strands, and their overlaps, texels
SOURCE_PSI, SOURCE_THETA, SOURCE_ROWS = 40.0, 50.0, 5.0   # degrees: where tiles may come from, and how far in latitude from where they go
EDGE_AT = 0.5         # the churning ball's edge: where its light has fallen half way from its shell to the backdrop
RAMP_N = 256
RIM_IN, RIM_OUT = 0.92, 1.26  # the churning ball's radii: the rim band each picture gives (inside it the ball's own surface)
RIM_ROWS, RIM_PAD, RIM_COLS = 128, 4, 2048   # about the pictures' own resolution round the rim


def logo_holes(imgs: dict, keys: list, art: np.ndarray, cx: float, cy: float, R: float, img01: np.ndarray, rr: np.ndarray) -> dict:
    reg01, reg_e01, placed01 = wl.exact_logo(img01, art, cx, cy, R)
    foot01 = placed01[..., 3] > 0.04
    holes = {}
    for k in keys:
        own, _ = wl.own_logo(imgs[k], art, reg_e01, reg01, R)
        holes[k] = ndimage.binary_dilation(foot01 | own, iterations=HOLE_GROW) & (rr < 0.8)
    return holes


def luma(img: np.ndarray) -> np.ndarray:
    return np.clip((img * wl.LUM).sum(-1), 0, 1)


def masked_blur(a: np.ndarray, valid: np.ndarray, sigma: float) -> tuple[np.ndarray, np.ndarray]:
    den = ndimage.gaussian_filter(valid.astype(np.float64), sigma)
    return ndimage.gaussian_filter(np.where(valid, a, 0.0), sigma) / np.maximum(den, 1e-6), den


def view_light(lums: dict, holes: dict, rr: np.ndarray) -> np.ndarray:
    """The light every picture's water is seen in (log brightness): the median of their blurred light,
    the logo's place filled smoothly from the pool round it."""
    stack = []
    for k, y in lums.items():
        valid = ~holes[k] & (rr < 0.985)
        lit, den = masked_blur(np.log(np.maximum(y, Y_FLOOR)), valid, LIGHT_SIGMA)
        lit[(den < 0.2) | ~(rr < 1.0)] = np.nan
        stack.append(lit)
    with np.errstate(all='ignore'):
        med = np.nanmedian(np.stack(stack), axis=0)
    miss = np.isnan(med)
    inside = miss & (rr < 0.9)
    filled = wp.harmonic_fill(np.where(miss, 0, med)[..., None], inside)[..., 0]
    out_miss = miss & ~inside
    if out_miss.any():                                                    # past the rim: the nearest light
        idx = ndimage.distance_transform_edt(out_miss, return_distances=False, return_indices=True)
        filled = filled[idx[0], idx[1]]
    return ndimage.gaussian_filter(filled, 16.0)


def churn_ball(lums: dict, cx: float, cy: float, R: float):
    """The churning ball as the pictures draw it: larger than keyframe 01's (the water swells while it
    thinks) and a little lower. Each picture's edge in 64 directions (where its light has fallen EDGE_AT
    of the way from the shell to the backdrop), a circle fitted through it (robustly: spray reaches past
    the edge), and the median of the pictures' circles. In R, +y up, from keyframe 01's centre."""
    from scipy import optimize
    bins = np.linspace(0.8, 1.3, 101)
    rc = 0.5 * (bins[:-1] + bins[1:])
    fits = []
    for k, y0 in lums.items():
        y = ndimage.gaussian_filter(y0, 3)
        h, w = y.shape
        yy, xx = np.mgrid[0:h, 0:w]
        th = np.arctan2(cy - yy - 0.5, xx + 0.5 - cx)
        r = np.hypot(xx + 0.5 - cx, cy - yy - 0.5) / R
        sector = np.clip(((th + np.pi) / (2 * np.pi) * 64).astype(int), 0, 63)
        ring = np.digitize(r, bins) - 1
        ok = (ring >= 0) & (ring < 100)
        idx = sector[ok] * 100 + ring[ok]
        prof = (np.bincount(idx, weights=y[ok], minlength=6400) / np.maximum(np.bincount(idx, minlength=6400), 1)).reshape(64, 100)
        e = []
        for sct in range(64):
            pr = prof[sct]
            top = pr[(rc > 0.85) & (rc < 1.05)].max()
            back = np.median(pr[rc > 1.22])
            above = np.nonzero(pr > back + EDGE_AT * (top - back))[0]
            e.append(rc[above.max()] if len(above) else np.nan)
        e = np.array(e)
        ang = -np.pi + (np.arange(64) + 0.5) * 2 * np.pi / 64
        good = ~np.isnan(e)
        px, py = (e * np.cos(ang))[good], (e * np.sin(ang))[good]
        fits.append(optimize.least_squares(lambda q: np.hypot(px - q[0], py - q[1]) - q[2], [0, 0, 1.0], loss='soft_l1', f_scale=0.02).x)
    fits = np.array(fits)
    bx, by, br = np.median(fits, axis=0)
    return float(bx), float(by), float(br), fits


def axis_score(a: np.ndarray, x, y, z, a_s, w) -> float:
    """How well the flow round axis a (a x point, seen from the front) lines up with directions a_s (weights w)."""
    vx = a[1] * z - a[2] * y
    vy = a[2] * x - a[0] * z
    return float((w * np.cos(2 * (np.arctan2(vy, vx) - a_s))).sum() / w.sum())


def unit(az: float, el: float) -> np.ndarray:
    return np.array([np.cos(el) * np.cos(az), np.cos(el) * np.sin(az), np.sin(el)])


def fit_axis(imgs: dict, holes: dict, cx: float, cy: float, R: float, rr: np.ndarray, xx: np.ndarray, yy: np.ndarray, ball):
    """The axis the pictures' bright bands run round: along each band's ridge (the light's strongest
    negative curvature across it, weighted by how strong and how bright), the flow round the axis
    should run along the band."""
    sub = np.zeros(rr.shape, bool)
    sub[::6, ::6] = True
    s = RIDGE_SIGMA
    px_, py_, ang, wt = [], [], [], []
    for k, img in imgs.items():
        lum = (img * wl.LUM).sum(2)
        valid = ~ndimage.binary_dilation(holes[k], iterations=16) & (rr < 0.92)
        # the logo's place takes the light round it, so its edges make no ridges
        base = ndimage.gaussian_filter(np.where(valid, lum, 0), 30) / np.maximum(ndimage.gaussian_filter(valid * 1.0, 30), 1e-3)
        lum = np.where(valid, lum, base)
        hxx = ndimage.gaussian_filter(lum, s, order=(0, 2))
        hyy = ndimage.gaussian_filter(lum, s, order=(2, 0))
        hxy = ndimage.gaussian_filter(lum, s, order=(1, 1))
        lam = 0.5 * (hxx + hyy - np.sqrt((hxx - hyy) ** 2 + 4 * hxy ** 2))
        across = 0.5 * np.arctan2(2 * hxy, hxx - hyy) + np.pi / 2   # image angle of the most negative curvature
        sel = valid & sub
        px_.append(((xx[sel] + 0.5 - cx) / R - ball[0]) / ball[2])    # on the churning ball
        py_.append(((cy - yy[sel] - 0.5) / R - ball[1]) / ball[2])
        ang.append(-(across[sel] + np.pi / 2))                       # along the ridge, scene angle (+y up)
        wt.append(np.clip(-lam[sel], 0, None) * ndimage.gaussian_filter(lum, s)[sel] ** 2)
    x, y = np.concatenate(px_), np.concatenate(py_)
    a_s, w = np.concatenate(ang), np.concatenate(wt)
    inb = x * x + y * y < 0.95 ** 2
    x, y, a_s, w = x[inb], y[inb], a_s[inb], w[inb]
    z = np.sqrt(np.clip(1 - x * x - y * y, 0, 1))
    best = max((axis_score(unit(az, el), x, y, z, a_s, w), az, el)
               for az in np.radians(np.arange(0, 180, 3.0)) for el in np.radians(np.arange(-75, 76, 3.0)))
    _, az0, el0 = best
    best = max((axis_score(unit(az, el), x, y, z, a_s, w), az, el)
               for az in az0 + np.radians(np.arange(-3, 3.01, 0.5)) for el in el0 + np.radians(np.arange(-3, 3.01, 0.5)))
    score, az, el = best
    a = unit(az, el)
    # turn so the front streams from lower left to upper right (the brief's vortex, and the pictures' bands)
    front = np.cross(a, [0, 0, 1.0])
    if front[0] + front[1] < 0:
        a = -a
    return a, score


def rot(a: np.ndarray, ang: float) -> np.ndarray:
    """Rotation by ang about unit axis a (right hand)."""
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(ang) * k + (1 - np.cos(ang)) * (k @ k)


def face_dirs(face: int, n: int) -> np.ndarray:
    """Unit directions of a cube face's texel centres (OpenGL's cube map faces: +X -X +Y -Y +Z -Z)."""
    c = (np.arange(n) + 0.5) / n * 2 - 1
    sc, tc = np.meshgrid(c, c)                  # rows are t
    one = np.ones_like(sc)
    d = [np.stack([one, -tc, -sc], -1), np.stack([-one, -tc, sc], -1), np.stack([sc, one, tc], -1),
         np.stack([sc, -one, -tc], -1), np.stack([sc, -tc, one], -1), np.stack([-sc, -tc, -one], -1)][face]
    return d / np.linalg.norm(d, axis=-1, keepdims=True)


def cube_sample(faces: list, d: np.ndarray) -> np.ndarray:
    """Bilinear lookup of a one-channel cube map (faces as above) at directions d (..., 3)."""
    n = faces[0].shape[0]
    major = np.argmax(np.abs(d), -1)
    out = np.zeros(d.shape[:-1])
    x, y, z = d[..., 0], d[..., 1], d[..., 2]
    table = {0: (-z, -y, x), 1: (z, -y, x), 2: (x, z, y), 3: (x, -z, y), 4: (x, -y, z), 5: (-x, -y, z)}
    for f in range(6):
        axis_i = f // 2
        sel = (major == axis_i) & ((d[..., axis_i] > 0) if f % 2 == 0 else (d[..., axis_i] <= 0))
        if not sel.any():
            continue
        sc, tc, ma = table[f]
        s = 0.5 * (sc[sel] / np.abs(ma[sel]) + 1) * n - 0.5
        t = 0.5 * (tc[sel] / np.abs(ma[sel]) + 1) * n - 0.5
        out[sel] = ndimage.map_coordinates(faces[f], [t, s], order=1, mode='nearest')
    return out


def encode(a: np.ndarray, lo: float, hi: float) -> np.ndarray:
    return np.clip(np.round((a - lo) / (hi - lo) * 255), 0, 255).astype(np.uint8)


def decode(a8: np.ndarray, lo: float, hi: float) -> np.ndarray:
    return lo + a8.astype(np.float64) / 255 * (hi - lo)


def light_texture(light: np.ndarray, cx: float, cy: float, R: float):
    """The light as the engine holds it: LIGHT_N texels a side over +-LIGHT_SPAN R, 8 bits over its range."""
    g = (np.arange(LIGHT_N) + 0.5) / LIGHT_N * 2 - 1
    gx_, gy_ = np.meshgrid(g * LIGHT_SPAN, -g * LIGHT_SPAN)
    lt = ndimage.map_coordinates(light, [cy - gy_ * R - 0.5, cx + gx_ * R - 0.5], order=1, mode='nearest')
    lo = float(np.floor(lt.min() * 100) / 100)
    hi = float(np.ceil(lt.max() * 100) / 100)
    return encode(lt, lo, hi), lo, hi


def light_as_drawn(l8: np.ndarray, lo: float, hi: float, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
    """The engine's light at scene points (R, +y up): the 8 bit texture, bilinear, clamped at its edge."""
    u = (xs / (2 * LIGHT_SPAN) + 0.5) * LIGHT_N - 0.5
    v = (-ys / (2 * LIGHT_SPAN) + 0.5) * LIGHT_N - 0.5
    return ndimage.map_coordinates(decode(l8, lo, hi), [v, u], order=1, mode='nearest')


def colour_scale(imgs: dict, holes: dict, rr: np.ndarray) -> np.ndarray:
    """The pictures' colour at each brightness (RAMP_N steps over 0..1, at the texels' middles): the
    median colour of their water in narrow brightness bins, carried to black and to white at the ends."""
    cols = np.concatenate([img[~holes[k] & (rr < 0.98)] for k, img in imgs.items()])
    y = luma(cols)
    nb = 96
    edges = np.quantile(y, np.linspace(0, 1, nb + 1))
    idx = np.clip(np.searchsorted(edges, y, side='right') - 1, 0, nb - 1)
    full = [b for b in range(nb) if (idx == b).any()]               # (clipped whites can leave a bin empty)
    yc = np.array([np.median(y[idx == b]) for b in full])
    med = np.array([np.median(cols[idx == b], axis=0) for b in full])
    med = ndimage.uniform_filter1d(med, 3, axis=0, mode='nearest')
    u = (np.arange(RAMP_N) + 0.5) / RAMP_N
    ramp = np.stack([np.interp(u, yc, med[:, c]) for c in range(3)], -1)
    low = u < yc[0]
    ramp[low] = med[0] * (u[low] / yc[0])[:, None]                   # darker than any water: the same hue, darker
    high = u > yc[-1]
    t = ((u[high] - yc[-1]) / max(1 - yc[-1], 1e-6))[:, None]
    ramp[high] = med[-1] * (1 - t) + t                                # brighter: on to white
    return np.clip(ramp, 0, 1)


def ramp_colour(ramp: np.ndarray, y: np.ndarray) -> np.ndarray:
    """The colour scale at brightness y, as the engine reads it (linear between texel middles)."""
    u = np.clip(y, 0, 1) * RAMP_N - 0.5
    i0 = np.clip(np.floor(u).astype(int), 0, RAMP_N - 1)
    i1 = np.clip(i0 + 1, 0, RAMP_N - 1)
    f = np.clip(u - np.floor(u), 0, 1)[..., None]
    f = np.where((u < 0)[..., None], 0.0, f)
    return ramp[i0] * (1 - f) + ramp[i1] * f


# ---------- the pictures unrolled round the axis ----------

def frame_axes(a: np.ndarray):
    """e1: the direction square to the axis nearest the viewer (azimuth 0, the front); e2 = a x e1, where a turn takes the front."""
    z = np.array([0, 0, 1.0])
    e1 = z - (z @ a) * a
    e1 /= np.linalg.norm(e1)
    return e1, np.cross(a, e1)


def strip_dirs(a: np.ndarray, e1: np.ndarray, e2: np.ndarray) -> np.ndarray:
    """View directions of the unrolled texels: rows latitude -90..90, columns azimuth -PSI_MAX..PSI_MAX (deg)."""
    psi = np.radians(-PSI_MAX + (np.arange(int(round(2 * PSI_MAX / DEG))) + 0.5) * DEG)
    th = np.radians(-90 + (np.arange(int(round(180 / DEG))) + 0.5) * DEG)
    P, T = np.meshgrid(psi, th)
    ct = np.cos(T)[..., None]
    return ct * (np.cos(P)[..., None] * e1 + np.sin(P)[..., None] * e2) + np.sin(T)[..., None] * a


def unroll(lum: np.ndarray, hole: np.ndarray, light: np.ndarray, v: np.ndarray, cx: float, cy: float, R: float, ball):
    """One picture unrolled from the churning ball: its material (log brightness over the light), where it shows water, and its logo."""
    px = cx + (ball[0] + v[..., 0] * ball[2]) * R - 0.5
    py = cy - (ball[1] + v[..., 1] * ball[2]) * R - 0.5
    valid = (v[..., 2] > 0.12) & (v[..., 0] ** 2 + v[..., 1] ** 2 < 0.985 ** 2)
    y = np.clip(ndimage.map_coordinates(lum, [py, px], order=3, mode='nearest'), Y_FLOOR, 1)
    lt = ndimage.map_coordinates(light, [py, px], order=1, mode='nearest')
    hl = ndimage.map_coordinates(hole.astype(np.float32), [py, px], order=1, mode='nearest') > 0.25
    return (np.log(y) - lt).astype(np.float32), valid, hl & valid


def cut_path(E: np.ndarray) -> np.ndarray:
    """The least-cost path down E (rows x cols), one column a row, moving at most one column a row."""
    C = E.astype(np.float64).copy()
    n, w = C.shape
    for r in range(1, n):
        p = C[r - 1]
        C[r] += np.minimum(np.minimum(np.r_[np.inf, p[:-1]], p), np.r_[p[1:], np.inf])
    path = np.empty(n, int)
    path[-1] = int(np.argmin(C[-1]))
    for r in range(n - 2, -1, -1):
        c = path[r + 1]
        lo, hi = max(c - 1, 0), min(c + 2, w)
        path[r] = lo + int(np.argmin(C[r, lo:hi]))
    return path


def window_std(a: np.ndarray, th: int, tw: int) -> np.ndarray:
    """The spread of a over every th x tw window (top left corners)."""
    i1 = np.pad(a.astype(np.float64), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    i2 = np.pad(a.astype(np.float64) ** 2, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    n = th * tw
    s1 = i1[th:, tw:] - i1[:-th, tw:] - i1[th:, :-tw] + i1[:-th, :-tw]
    s2 = i2[th:, tw:] - i2[:-th, tw:] - i2[th:, :-tw] + i2[:-th, :-tw]
    return np.sqrt(np.maximum(s2 / n - (s1 / n) ** 2, 0))


def smooth01(t: np.ndarray) -> np.ndarray:
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def carry(a: np.ndarray, zone: np.ndarray, base: np.ndarray) -> np.ndarray:
    """a inside `zone` carried across from `base` along the rows (the strands run along them), then
    smoothed across the rows inside the zone, blending at its edge."""
    out = a.copy()
    cols = np.arange(a.shape[1])
    for r in np.nonzero(zone.any(1))[0]:
        k = base[r]
        if k.sum() >= 2:
            out[r, zone[r]] = np.interp(cols[zone[r]], cols[k], a[r, k])
    sm = ndimage.gaussian_filter(out, (0.6 * LOW_SIGMA, 2.0))
    wz = ndimage.gaussian_filter(zone.astype(np.float64), 6.0)
    return np.where(zone, sm, wz * sm + (1 - wz) * out)


def fill_logo(m: np.ndarray, valid: np.ndarray, hole: np.ndarray, low0: np.ndarray, highs: list, oks: list, rng):
    """One picture's unrolled material with the water under its logo made up: its broad light and shade
    carried across from either side along the strands, and fine water quilted in over that from tiles of
    all the pictures' own fine water, from the edge of the hole inward (Efros and Freeman's image
    quilting, with their minimum error boundary cut). Tiles are long along the strands, come from near
    the same latitude where their picture is sharp, are used once each, and are as lively as the water
    round about (the broad light no longer decides which tile fits, so none is a flat patch)."""
    TW, TH, OW, OH = TILE_W, TILE_H, LAP_W, LAP_H
    known = valid & ~hole
    zone = ndimage.binary_dilation(hole, iterations=int(2 * LOW_SIGMA)) & valid
    base = valid & ~zone
    low = carry(low0, zone, base)
    hi = np.where(known, m - low, 0.0)
    act0, _ = masked_blur(hi * hi, known & ~ndimage.binary_dilation(hole, iterations=int(LOW_SIGMA)), LOW_SIGMA * 1.5)
    act = np.sqrt(np.maximum(carry(act0, zone, base), 0))
    H, W = m.shape
    kn = known.copy()
    region = ndimage.binary_dilation(hole, iterations=OH) & valid
    cands, stds = [], []
    for k, ok in enumerate(oks):
        ii = np.pad(ok.astype(np.int32), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
        full = ii[TH:, TW:] - ii[:-TH, TW:] - ii[TH:, :-TW] + ii[:-TH, :-TW]
        r, c = np.nonzero(full[::2, ::2] == TH * TW)
        r, c = r * 2, c * 2
        cands.append(np.stack([np.full(len(r), k), r, c], 1))
        stds.append(window_std(highs[k], TH, TW)[r, c])
    cands = np.concatenate(cands)
    stds = np.concatenate(stds)
    keep = stds >= np.percentile(stds, 15)
    cands, stds = cands[keep], stds[keep]
    used = np.zeros(len(cands), bool)
    S = np.stack(highs)
    ar_h, ar_w = np.arange(TH), np.arange(TW)
    dist = ndimage.distance_transform_edt(hole)
    ys, xs = np.nonzero(hole)
    wins = []
    for ty in range(max(int(ys.min()) - OH, 0), min(int(ys.max()) + 1, H - TH), TH - OH):
        for tx in range(max(int(xs.min()) - OW, 0), min(int(xs.max()) + 1, W - TW), TW - OW):
            f = hole[ty:ty + TH, tx:tx + TW]
            if f.any():
                wins.append((float(dist[ty:ty + TH, tx:tx + TW][f].min()), ty, tx))
    wins.sort()
    rows_lim = int(round(SOURCE_ROWS / DEG))
    for _, ty, tx in wins:
        near_i = np.nonzero((np.abs(cands[:, 1] - ty) < rows_lim) & ~used)[0]
        if len(near_i) == 0:
            continue
        pick_i = near_i[rng.choice(len(near_i), size=min(1500, len(near_i)), replace=False)]
        pick = cands[pick_i]
        win = S[pick[:, 0, None, None], pick[:, 1, None, None] + ar_h[None, :, None], pick[:, 2, None, None] + ar_w[None, None, :]]
        K = kn[ty:ty + TH, tx:tx + TW]
        F = region[ty:ty + TH, tx:tx + TW]
        cur = hi[ty:ty + TH, tx:tx + TW]
        err = ACT_WEIGHT * (stds[pick_i] - float(act[ty + TH // 2, tx + TW // 2])) ** 2
        if K.any():
            err = err + ((win - cur) ** 2 * K).sum((1, 2)) / K.sum()
        best = np.argsort(err)[:8]
        choice = best[rng.integers(len(best))]
        used[pick_i[choice]] = True
        tile = win[choice]
        # the cut: on each side where the tile overlaps water already there, keep that water up to the seam
        E = ndimage.uniform_filter(np.where(K, (tile - cur) ** 2, 0.0), 3)
        new = np.ones((TH, TW), bool)
        if K[:, :OW].mean() > 0.3:
            pth = cut_path(E[:, :OW])
            new &= ~(ar_w[None, :] < pth[:, None])
        if K[:, TW - OW:].mean() > 0.3:
            pth = cut_path(E[:, TW - OW:])
            new &= ~(ar_w[None, :] > (TW - OW + pth)[:, None])
        if K[:OH, :].mean() > 0.3:
            pth = cut_path(E[:OH, :].T)
            new &= ~(ar_h[:, None] < pth[None, :])
        if K[TH - OH:, :].mean() > 0.3:
            pth = cut_path(E[TH - OH:, :].T)
            new &= ~(ar_h[:, None] > (TH - OH + pth)[None, :])
        new = (new | ~K) & F
        alpha = ndimage.uniform_filter(new.astype(float), 3)
        alpha = np.where(F & ~K, 1.0, np.where(F, alpha, 0.0))
        hi[ty:ty + TH, tx:tx + TW] = alpha * tile + (1 - alpha) * cur
        kn[ty:ty + TH, tx:tx + TW] |= F
    left = hole & ~kn
    if left.any():                                          # (none expected) the nearest water
        idx = ndimage.distance_transform_edt(left, return_distances=False, return_indices=True)
        hi = hi[idx[0], idx[1]]
    return np.where(region | hole, low + hi, m).astype(np.float32), int(used.sum())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('keyframes')
    ap.add_argument('logo')
    ap.add_argument('--out', default='public/water/churn')
    ap.add_argument('--ts', default='lib/water/image/churn.ts')
    ap.add_argument('--preview', default=None)
    ap.add_argument('--cache', default=None, help='an .npz for the logos found (they take most of the time)')
    args = ap.parse_args()
    t0 = time.time()

    def say(s: str) -> None:
        print(f'{s}  [{time.time() - t0:.0f} s]', flush=True)

    img01 = wp.load_rgb(os.path.join(args.keyframes, '01_00s_listening.png'))
    h, w, _ = img01.shape
    cx, cy, R, _ = wp.fit_rim(img01)
    xx, yy, rr = wl.frame_grid(h, w, cx, cy, R)
    say(f'frame: keyframe 01 rim ({cx:.2f}, {cy:.2f}) R {R:.2f} px')
    imgs = {k: wp.load_rgb(os.path.join(args.keyframes, CHURN[k] + '.png')) for k in CAND}
    cached = dict(np.load(args.cache)) if args.cache and os.path.exists(args.cache) else {}
    holes = {k: cached[f'h{k}'] for k in CAND if f'h{k}' in cached}
    missing = [k for k in CAND if k not in holes]
    if missing:
        holes.update(logo_holes(imgs, missing, wp.load_rgba(args.logo), cx, cy, R, img01, rr))
        if args.cache:
            cached.update({f'h{k}': v for k, v in holes.items()})
            np.savez_compressed(args.cache, **cached)
    say(f'logos found ({len(missing)} new)')
    lums = {k: luma(img) for k, img in imgs.items()}
    ball = churn_ball(lums, cx, cy, R)
    bx, by, br, fits = ball
    say(f'the churning ball: centre ({bx:+.3f}, {by:+.3f}) R, radius {br:.3f} R (keyframe 01: 1); '
        f'pictures {", ".join(f"{k:02d} {f[2]:.3f}" for k, f in zip(CAND, fits))}')
    brr = np.hypot((xx + 0.5 - cx) / R - bx, (cy - yy - 0.5) / R - by) / br

    # the light, as the engine will hold it, at every pixel of the pictures
    l8, l_lo, l_hi = light_texture(view_light(lums, holes, brr), cx, cy, R)
    xs = (xx + 0.5 - cx) / R
    ys = (cy - yy - 0.5) / R
    light = light_as_drawn(l8, l_lo, l_hi, xs, ys)
    ic, jc, jr = int(cy), int(cx), int(cx - 0.95 * R)
    say(f'light: brightness {np.exp(light[ic, jc]):.3f} in the middle, {np.exp(light[ic, jr]):.3f} at the rim')
    ramp = colour_scale(imgs, holes, brr)
    rec = {k: ramp_colour(ramp, lums[k]) for k in CAND}
    err = np.sqrt(np.mean(np.concatenate([(rec[k] - imgs[k])[~holes[k] & (brr < 0.98)] for k in CAND]) ** 2, axis=0))
    say(f'colour scale: the pictures from their brightness alone to {err.round(4)} rms (r, g, b)')

    axis, score = fit_axis(imgs, holes, cx, cy, R, brr, xx, yy, ball)
    e1, e2 = frame_axes(axis)
    say(f'axis the bands run round: ({axis[0]:.3f}, {axis[1]:.3f}, {axis[2]:.3f}), alignment {score:.3f}; '
        f'the front streams toward ({e2[0]:.2f}, {e2[1]:.2f})')

    # each picture unrolled round the axis (its own azimuth: 0 where it faced the viewer)
    v = strip_dirs(axis, e1, e2)
    H, W = v.shape[:2]
    rows_deg = -90 + (np.arange(H) + 0.5) * DEG
    cols_deg = -PSI_MAX + (np.arange(W) + 0.5) * DEG
    mats_all, valids_all, hls_all = [], [], []
    for k in CAND:
        m, valid, hl = unroll(lums[k], holes[k], light, v, cx, cy, R, ball)
        mats_all.append(m)
        valids_all.append(valid)
        hls_all.append(hl)
    say(f'unrolled: {W} x {H} texels each ({DEG} deg)')
    lows0 = [masked_blur(mats_all[i], valids_all[i] & ~hls_all[i], LOW_SIGMA)[0] for i in range(len(CAND))]

    # which four, in which order: where one meets the next (half a slot either side of its front) their
    # broad light and shade should carry on. Picture i's water is at body azimuth -slot i: its left side
    # (psi -slot/2) meets the next one's right side (psi +slot/2).
    N = N_PICK
    slot = 360.0 / N
    half = int(round(slot / 2 / DEG))
    c0 = int(round(PSI_MAX / DEG))
    lb = int(round(LOW_BLEND / DEG))
    lat_ok = (np.abs(rows_deg) < 60)[:, None]

    def meet_cost(i: int, j: int) -> float:
        A = lows0[i][:, c0 - half - lb:c0 - half + lb]
        B = lows0[j][:, c0 + half - lb:c0 + half + lb]
        ok = valids_all[i][:, c0 - half - lb:c0 - half + lb] & valids_all[j][:, c0 + half - lb:c0 + half + lb] & lat_ok
        return float(np.mean((A - B)[ok] ** 2))

    first = CAND.index(FIRST)
    best = None
    for perm in itertools.permutations([i for i in range(len(CAND)) if i != first], N - 1):
        seq = [first, *perm]
        cost = sum(meet_cost(seq[t], seq[(t + 1) % N]) for t in range(N))
        if best is None or cost < best[0]:
            best = (cost, seq)
    pick = best[1]
    order = [CAND[i] for i in pick]
    say(f'round the ball: {", ".join(k_name(k) for k in order)}; where they meet their broad light differs by '
        f'{np.sqrt(best[0] / N):.3f} (ln, rms)')

    # under each logo: the broad light carried across, the pictures' own fine water quilted in over it
    rng = np.random.default_rng(2911)
    src_zone = (np.abs(cols_deg)[None, :] < SOURCE_PSI) & (np.abs(rows_deg)[:, None] < SOURCE_THETA)
    highs_all, oks_all = [], []
    for i in range(len(CAND)):
        far = valids_all[i] & ~ndimage.binary_dilation(hls_all[i], iterations=int(2 * LOW_SIGMA))
        highs_all.append(np.where(far, mats_all[i] - lows0[i], 0.0).astype(np.float32))
        oks_all.append(far & src_zone)
    mats, valids = [], []
    for i in pick:
        m, n = fill_logo(mats_all[i], valids_all[i], hls_all[i], lows0[i], highs_all, oks_all, rng)
        mats.append(m)
        valids.append(valids_all[i])
        say(f'picture {CAND[i]:02d}: {int(hls_all[i].sum())} texels under the logo, its fine water quilted from {n} tiles')

    # round the ball: picture t faces the viewer at turn slot t, so its water sits at body azimuth -slot t.
    # The fine water: each picture's own outright, the seam cut where the two are most alike (through the
    # dark gaps between strands). The broad light: across +-LOW_BLEND either side of half way.
    G = int(round(360 / DEG))
    off = [int(round((-slot * t - PSI_MAX) / DEG)) for t in range(N)]      # strip column 0 -> body column (mod G)
    band = int(round(SEAM_BAND / DEG))
    mid_i = c0 - half                                   # in strip t: half way to the next picture
    mid_n = c0 + half                                   # the same place in the next picture's strip
    lows = [masked_blur(mats[t], valids[t], LOW_SIGMA)[0] for t in range(N)]
    highs = [mats[t] - lows[t] for t in range(N)]
    seams = []
    for t in range(N):
        n_ = (t + 1) % N
        a_ = highs[t][:, mid_i - band:mid_i + band]
        b_ = highs[n_][:, mid_n - band:mid_n + band]
        va = valids[t][:, mid_i - band:mid_i + band]
        vb = valids[n_][:, mid_n - band:mid_n + band]
        E = np.where(va & vb, ndimage.gaussian_filter((a_ - b_) ** 2, 1.5), 0.0)
        E = E + np.where(va ^ vb, 4.0, 0.0)                                 # one of them sees no water there
        E = E + 0.002 * ((np.arange(2 * band) - band + 0.5) / band) ** 2    # a little toward half way
        seams.append(cut_path(E) + mid_i - band)                            # strip t's column: from it on, picture t
        say(f'seam {k_name(order[t])} | {k_name(order[n_])}: wanders {np.ptp(seams[-1]) * DEG:.1f} deg')
    acc_h = np.zeros((H, G), np.float32)
    w_h = np.zeros((H, G), np.float32)
    acc_l = np.zeros((H, G), np.float32)
    w_l = np.zeros((H, G), np.float32)
    cols = np.arange(W)[None, :]
    psi_c = cols_deg[None, :]
    wl_strip = smooth01((psi_c + slot / 2 + LOW_BLEND) / (2 * LOW_BLEND)) * smooth01((slot / 2 + LOW_BLEND - psi_c) / (2 * LOW_BLEND))
    for t in range(N):
        prev = (t - 1) % N
        lo_col = seams[t][:, None]                                         # its seam with the next picture (strip t)
        hi_col = (seams[prev] + (off[prev] - off[t]) % G)[:, None]         # its seam with the one before, in strip t
        d = np.minimum(cols - lo_col, hi_col - cols).astype(np.float64)
        wh = np.clip((d + 2.0) / 4.0, 0, 1) * valids[t]
        wl_ = wl_strip * valids[t]
        g = (np.arange(W) + off[t]) % G                                    # no column twice: plain adds
        acc_h[:, g] += wh * highs[t]
        w_h[:, g] += wh
        acc_l[:, g] += wl_ * lows[t]
        w_l[:, g] += wl_
    body = np.where((w_h > 1e-4) & (w_l > 1e-4), acc_l / np.maximum(w_l, 1e-4) + acc_h / np.maximum(w_h, 1e-4), np.nan)
    del acc_h, w_h, acc_l, w_l
    miss = np.isnan(body)
    say(f'round the ball: {100 * (1 - miss.mean()):.1f}% from the pictures (the rest round the poles, at the rim)')
    if miss.any():
        idx = ndimage.distance_transform_edt(miss, return_distances=False, return_indices=True)
        body = body[idx[0], idx[1]]

    # the cube map, from the unrolled ball (body directions: the view's at turn 0)
    PAD = 16
    padded = np.concatenate([body[:, -PAD:], body, body[:, :PAD]], 1)
    coef = ndimage.spline_filter(padded, order=3, mode='nearest')     # cubic: the water stays as sharp as it is
    faces = []
    for f in range(6):
        d = face_dirs(f, FACE)
        th = np.degrees(np.arcsin(np.clip(d @ axis, -1, 1)))
        ph = np.degrees(np.arctan2(d @ e2, d @ e1)) % 360
        faces.append(ndimage.map_coordinates(coef, [np.clip((th + 90) / DEG - 0.5, 0, H - 1), ph / DEG - 0.5 + PAD], order=3, mode='nearest', prefilter=False))
    atlas = np.zeros((2 * FACE, 3 * FACE))
    for f in range(6):
        atlas[(f // 3) * FACE:(f // 3 + 1) * FACE, (f % 3) * FACE:(f % 3 + 1) * FACE] = faces[f]
    m_lo = float(np.floor(np.percentile(atlas, 0.005) * 100) / 100)
    m_hi = float(np.ceil(np.percentile(atlas, 99.995) * 100) / 100)
    a8 = encode(atlas, m_lo, m_hi)
    os.makedirs(args.out, exist_ok=True)
    mat_path = os.path.join(args.out, 'material.webp')
    Image.fromarray(a8, 'L').save(mat_path, 'WEBP', quality=95, method=6)
    stored = np.asarray(Image.open(mat_path).convert('L'))
    say(f'wrote {mat_path}: {a8.shape[1]} x {a8.shape[0]}, {os.path.getsize(mat_path) // 1024} KB; '
        f'range {m_lo} to {m_hi}; as stored within {np.abs(stored.astype(int) - a8).mean():.2f} of 255 on average')
    light_path = os.path.join(args.out, 'light.png')
    Image.fromarray(l8, 'L').save(light_path, optimize=True)
    say(f'wrote {light_path}: {os.path.getsize(light_path) // 1024} KB')

    # each picture's rim, unrolled: u = th / 2pi + 1/2 (th from +x, counter-clockwise), v the radius
    bandr = RIM_ROWS + RIM_PAD
    NR = len(CAND)
    rim_rgb = np.zeros((bandr * NR, RIM_COLS, 3))
    rim_a = np.zeros((bandr * NR, RIM_COLS))
    thr = ((np.arange(RIM_COLS) + 0.5) / RIM_COLS - 0.5) * 2 * np.pi
    rho = RIM_IN + (np.arange(RIM_ROWS) + 0.5) / RIM_ROWS * (RIM_OUT - RIM_IN)
    TH, RHO = np.meshgrid(thr, rho)
    sx = cx + (bx + RHO * np.cos(TH) * br) * R - 0.5
    sy = cy - (by + RHO * np.sin(TH) * br) * R - 0.5
    pre = 0.45 * (2 * np.pi * br * R / RIM_COLS)
    for j, k in enumerate(CAND):
        img = imgs[k]
        far = np.median(img[(rr > 1.3) & (rr < 1.34)], axis=0)
        fade = 1 - wp.smoothstep(1.24, 1.36, rr)
        a_out = np.clip((np.clip(img - far, 0, 1) / np.maximum(1 - far, 1e-6)).max(2), 0, 1) * fade
        p_out = np.clip(img - (1 - a_out[..., None]) * far, 0, 1) * fade[..., None]
        a_s = ndimage.map_coordinates(ndimage.gaussian_filter(a_out, pre), [sy, sx], order=1, mode='constant')
        p_s = np.stack([ndimage.map_coordinates(ndimage.gaussian_filter(p_out[..., c], pre), [sy, sx], order=1, mode='constant') for c in range(3)], -1)
        rim_rgb[j * bandr:j * bandr + RIM_ROWS] = p_s
        rim_a[j * bandr:j * bandr + RIM_ROWS] = a_s
    rim_path = os.path.join(args.out, 'rims.webp')
    wl.save_plate(rim_rgb, rim_a, rim_path, quality=85, seed=4242)
    say(f'wrote {rim_path}: {RIM_COLS} x {bandr * NR}, {os.path.getsize(rim_path) // 1024} KB')

    def f3(vv) -> str:
        return ', '.join(f'{float(x):.5f}' for x in vv)

    ramp8 = np.clip(np.round(ramp * 255), 0, 255).astype(int)
    ramp_txt = ',\n    '.join(', '.join(str(int(x)) for x in ramp8[i:i + 16].reshape(-1)) for i in range(0, RAMP_N, 16))
    ts = f"""// lib/water/image/churn.ts
// Generated by scripts/water_material.py from the owner's keyframes: do not edit by hand.
// The churning water's material for the 3D ball: the pictures' own water wrapped round the ball.

export const CHURN = {{
  /**
   * The material: a cube map, faces +X -X +Y (top row) and -Y +Z -Z, `face` texels a side, grey: the
   * pictures' brightness over the light they were seen in, ln, from matRange[0] (black) to [1] (white).
   */
  material: '/water/churn/material.webp',
  face: {FACE},
  matRange: [{m_lo:.2f}, {m_hi:.2f}] as const,
  /** The light the pictures' water is seen in (it stays with the viewer), over +-lightSpan R round the ball: ln brightness, grey over lightRange. */
  light: '/water/churn/light.png',
  lightSpan: {LIGHT_SPAN},
  lightRange: [{l_lo:.2f}, {l_hi:.2f}] as const,
  /** The pictures' colour at each brightness: {RAMP_N} steps over 0..1 (at the texels' middles), r g b 0..255. */
  ramp: [
    {ramp_txt},
  ] as const,
  /** The churning ball as the pictures draw it (R, +y up, from the listening ball's centre): centre x, y and radius. */
  ball: [{bx:.4f}, {by:.4f}, {br:.4f}] as const,
  /** The axis the pictures' bright bands run round (view space, +y up, +z to the viewer): the water turns about it. */
  axis: [{f3(axis)}] as const,
  /** The keyframes round the ball, in the order they face the viewer as it turns (each 1/{N} of a turn). */
  order: {json.dumps(order)} as const,
  /** The six raspy keyframes' rims ({', '.join(k_name(k) for k in CAND)}) unrolled round the ball (u: th / 2pi + 1/2, th from +x counter-clockwise; v: radius inner..outer, in the ball's radius), a band of rows + pad each. */
  rims: {{ src: '/water/churn/rims.webp', inner: {RIM_IN}, outer: {RIM_OUT}, rows: {RIM_ROWS}, pad: {RIM_PAD}, cols: {RIM_COLS}, bands: {len(CAND)} }},
}} as const;
"""
    with open(args.ts, 'w', encoding='utf-8', newline='\n') as f:
        f.write(ts)
    say(f'wrote {args.ts}')

    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
        dec = decode(stored, m_lo, m_hi)                                  # the material as stored
        dfaces = [dec[(f // 3) * FACE:(f // 3 + 1) * FACE, (f % 3) * FACE:(f % 3 + 1) * FACE] for f in range(6)]

        def render(xv: np.ndarray, yv: np.ndarray, ang: float) -> np.ndarray:
            qx, qy = (xv - bx) / br, (yv - by) / br
            r2 = qx * qx + qy * qy
            inb = r2 < 1
            vv = np.stack([qx[inb], qy[inb], np.sqrt(np.clip(1 - r2[inb], 0, 1))], -1)
            mm = cube_sample(dfaces, vv @ rot(axis, -ang).T)
            yb = np.exp(mm + light_as_drawn(l8, l_lo, l_hi, xv[inb], yv[inb]))
            out = np.full(xv.shape + (3,), 0.012)
            out[inb] = ramp_colour(ramp, yb)
            return out

        # the ball at a few turns, beside the picture that faces the viewer then (or the two it lies between)
        n = 520
        gg = (np.arange(n) + 0.5) / n * 2 - 1
        X, Yg = np.meshgrid(gg * 1.2, -gg * 1.2)
        lx = cx + X * R - 0.5
        ly = cy - Yg * R - 0.5
        tiles = []
        for j in range(4):
            ang = np.radians(slot * j / 2)
            col = render(X, Yg, ang)
            pic = imgs[order[j // 2]]
            ref = np.stack([ndimage.map_coordinates(pic[..., c], [ly, lx], order=1, mode='nearest') for c in range(3)], -1)
            tiles.append((np.clip(np.concatenate([ref, col], 1), 0, 1) * 255).astype(np.uint8))
        Image.fromarray(np.concatenate(tiles, 0)).save(os.path.join(args.preview, 'turns.jpg'), quality=88)
        # full size on the picture's own pixels (to set beside it 1:1): the first picture facing, then half a slot on
        for name, ang in (('full-0.png', 0.0), ('full-half.png', np.radians(slot / 2))):
            Image.fromarray((np.clip(render(xs, ys, ang), 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(args.preview, name))
        # the ball unrolled (in a middling light), the seams marked beneath
        mid = float(np.median(light[brr < 0.9]))
        flat = (ramp_colour(ramp, np.exp(body[::2, ::2] + mid)) * 255).astype(np.uint8)
        Image.fromarray(flat[::-1]).save(os.path.join(args.preview, 'unrolled.jpg'), quality=88)
        Image.fromarray((ramp_colour(ramp, np.linspace(0, 1, 512))[None].repeat(40, 0) * 255).astype(np.uint8)).save(os.path.join(args.preview, 'ramp.png'))
        # picture 11 unrolled round its logo, filled
        band_ = (np.abs(rows_deg) < 40)
        Image.fromarray((ramp_colour(ramp, np.exp(mats[0][band_][::-1] + mid)) * 255).astype(np.uint8)).save(os.path.join(args.preview, 'strip11.jpg'), quality=90)
        # how close the ball is to picture 11 where 11 faces the viewer, away from its logo
        f0 = render(xs, ys, 0.0)
        qx, qy = (xs - bx) / br, (ys - by) / br
        qz = np.sqrt(np.clip(1 - qx * qx - qy * qy, 0, 1))
        vq = np.stack([qx, qy, qz], -1)
        psi = np.degrees(np.arctan2(vq @ e2, vq @ e1))
        sel = (qx * qx + qy * qy < 0.9 ** 2) & (np.abs(psi) < slot / 2 - SEAM_BAND) & ~ndimage.binary_dilation(holes[order[0]], iterations=40)
        a_, b_ = luma(imgs[order[0]])[sel], luma(f0)[sel]
        say(f'the ball at turn 0 against picture {order[0]} where it faces the viewer, away from its logo: '
            f'brightness {b_.mean():.3f} against {a_.mean():.3f}, correlation {np.corrcoef(a_, b_)[0, 1]:.3f} '
            f'({int(sel.sum())} px)')
        say(f'previews in {args.preview}')
    say('done')
    return 0


def k_name(k: int) -> str:
    return f'{k:02d}'


if __name__ == '__main__':
    sys.exit(main())
