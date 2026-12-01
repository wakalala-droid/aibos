"""Finding the generated logo in the owner's keyframes, for the image water's build scripts.

Every keyframe of the handoff was generated with its own copy of the AI-BOS logo painted into the water.
The exact artwork goes where keyframe 01 has its logo (one place for all of them: the camera never moved),
and each picture's own logo (the mark and the wordmark registered apart, with any stroke round them) is
found so the water under it can be filled in. Used by scripts/water_material.py.
"""

from __future__ import annotations

import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.signal import fftconvolve

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import water_plate as wp  # noqa: E402  (the listening plate's own helpers)

LUM = np.array([0.2126, 0.7152, 0.0722])
WORDMARK = (7, 1564, 1864, 1954)   # the wordmark alone in the artwork's pixels (below the mark)


def frame_grid(h: int, w: int, cx: float, cy: float, R: float):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    return xx, yy, np.hypot(xx - cx, yy - cy) / R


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


def save_plate(premul: np.ndarray, alpha: np.ndarray, out: str, quality: int, seed: int) -> None:
    a = np.clip(alpha, 0, 1)
    p = np.minimum(np.clip(premul, 0, 1), a[..., None])
    straight = np.where(a[..., None] > 1e-6, p / np.maximum(a[..., None], 1e-6), 0)
    rng = np.random.default_rng(seed)
    a8 = np.clip(np.round((a + (rng.random(a.shape) - 0.5) / 255.0) * 255), 0, 255).astype(np.uint8)
    rgb8 = np.clip(np.round(straight * 255), 0, 255).astype(np.uint8)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray(np.dstack([rgb8, a8]), 'RGBA').save(out, 'WEBP', quality=quality, alpha_quality=100, method=6)
