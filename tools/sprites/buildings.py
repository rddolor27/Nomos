"""Workplaces, shops and civic buildings: original GBA-era top-down pixel art for Nomos.

Three-quarter view on whole 16-px tiles, lit from the top left, finished with a 1-px OUTLINE
ring. Signs are pictograms, never words. Doorways are 16 px wide inside, so the shared 18x22
blob body (16 px wide) fits through them. Buildings show their function only: no gold trim,
no grand or shabby variants, and police and jail imagery stays plain.

A standard building matches the houses: a 24-row roof, an eave line, a 21-row front wall and
a 2-px roof overhang, so a 4-tile building is 64x48 and eaves line up along a street.

Every building also gets a snow overlay: it is drawn a second time under lay_snow(), where the
roof helpers lay snow on every roof, and the pixels that change become `<name>_snow`.
"""
import math
from abc import ABC, abstractmethod
from contextlib import contextmanager

import icons
import spritekit as sk
from spritekit import TILE, Sheet, add_outline, map_symbols, render_ascii, hash_xy, extract_overlay

SYM = map_symbols(
    O='OUTLINE', W='WHITE', C='CREAM', c='CREAM_D', S='SAND', s='SAND_D',
    L='WOOD_L', w='WOOD', d='WOOD_D', g='GRASS_L', G='GRASS', l='LEAF_D',
    T='TEAL', t='TEAL_D', A='WATER_L', a='WATER', N='NAVY', n='NAVY_D',
    K='STONE_L', k='STONE', x='STONE_D', R='ROOF', r='ROOF_D', V='VERMILLION',
    Y='GOLD', y='BODY_S', P='PINK', p='PINK_D', U='PLUM', I='ICE_L', i='ICE',
)

ROOF = 24        # roof rows of a standard two-tile-deep building (the eave line follows)
WALL = 21        # front-wall rows between the eave line and the ground outline
DOOR_H = 18      # doorway rows including its top outline
UPPER = 13       # an upper storey's rows under the eave, over its cornice
CORNICE = 2      # cornice rows between an upper storey and the ground storey
STOREYS = UPPER + CORNICE + WALL


# ------------------------------------------------------------------ canvas
class Canvas(sk.Canvas):
    """A grid of palette symbols; '.' is transparent. Stamps skip '.' and ' ', and '_' erases."""

    symbols = SYM

    def __init__(self, w, h):
        super().__init__(w, h)
        self.under = []           # (x, y, rows) composited beneath the outlined art, unoutlined

    def put(self, x, y, ch):
        if ch == '_':
            self.erase(x, y)
        else:
            super().put(x, y, ch)

    def stand_prop(self, x, rows, flip=False):
        """A prop standing on the ground row: its bottom outline lands on the ground outline."""
        self.stamp_prop(x, self.h - len(rows), rows, flip)

    def fill_rect(self, x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.put(x, y, ch)

    def draw_hline(self, x0, x1, y, ch):
        self.fill_rect(x0, y, x1, y, ch)

    def draw_vline(self, x, y0, y1, ch):
        self.fill_rect(x, y0, x, y1, ch)

    def fill_pattern(self, x0, y0, x1, y1, pat, ramp=None, stagger=0, ox=0, oy=0):
        """Fill a box with a repeating ASCII pattern; each course of rows shifts by `stagger`."""
        ph, pw = len(pat), len(pat[0])
        for y in range(y0, y1 + 1):
            course, ry = divmod(y - y0 + oy, ph)
            for x in range(x0, x1 + 1):
                ch = pat[ry][(x - x0 + ox + course * stagger) % pw]
                self.put(x, y, ramp.get(ch, ch) if ramp else ch)

    def swap(self, x0, y0, x1, y1, mapping):
        for y in range(max(0, y0), min(self.h - 1, y1) + 1):
            for x in range(max(0, x0), min(self.w - 1, x1) + 1):
                ch = self.a[y][x]
                if ch in mapping:
                    self.a[y][x] = mapping[ch]

    def render_image(self):
        im = add_outline(render_ascii(self.get_rows(), SYM))
        if self.under:
            base = Canvas(self.w, self.h)
            for x, y, rows in self.under:
                base.stamp(x, y, rows)
            low = render_ascii(base.get_rows(), SYM)
            low.alpha_composite(im)
            im = low
        return im


class Sprite:
    """A finished drawing: the canvas plus the footprint in tiles, an optional anchor and, for the
    buildings added in October 2026, the pixel where people enter."""

    def __init__(self, c, footprint, anchor=None, door=None):
        self.c, self.footprint, self.anchor, self.door = c, footprint, anchor, door


# ------------------------------------------------------------------ materials
# Ramps map pattern letters H (highlight), B (base) and D (dark) to palette symbols.
RAMPS = {
    'terracotta': dict(H='S', B='R', D='r'),
    'slate': dict(H='K', B='k', D='x'),
    'green': dict(H='g', B='G', D='l'),
    'shingle': dict(H='L', B='w', D='d'),
    'thatch': dict(H='C', B='S', D='s'),
    'cream': dict(H='W', B='C', D='c'),
    'sand': dict(H='C', B='S', D='s'),
    'stone': dict(H='K', B='k', D='x'),
    'wood': dict(H='L', B='w', D='d'),
    'red': dict(H='p', B='V', D='r'),
    'snow': dict(H='W', B='W', D='I'),
}
SNOW_DECK = {'K': 'W', 'k': 'W', 'x': 'I'}     # stone decks and spires under snow

_snowing = False


@contextmanager
def lay_snow():
    """While active, every roof helper draws its roof under snow."""
    global _snowing
    _snowing = True
    try:
        yield
    finally:
        _snowing = False


def is_snowing():
    return _snowing


def add_with_snow(sheet, name, im, redraw, anchor=None, **meta):
    """Add a sprite and, when snow changes it, its `<name>_snow` overlay from redraw() under lay_snow()."""
    with lay_snow():
        snow = extract_overlay(im, redraw())
    if snow is None:
        sheet.add(name, im, anchor=anchor, **meta)
        return
    sheet.add(name, im, anchor=anchor, snow=f'{name}_snow', **meta)
    shape = {'footprint': meta['footprint']} if 'footprint' in meta else {}
    sheet.add(f'{name}_snow', snow, anchor=anchor, layer='snow', **shape)

BEAM_IN = 8                       # ridge beam inset from the roof ends
SHOULDER = [5, 3, 2, 1, 1, 0]     # rounded roof shoulders: inset per row under the beam
SHADE = {'C': 'c', 'W': 'C', 'S': 's', 'k': 'x', 'K': 'k', 'w': 'd', 'L': 'w', 'V': 'r', 'R': 'r'}


def pick_roof_mark(tex, rel, x, H, B, D):
    """Quiet surface marks on a roof face; rel is the row index under the beam."""
    if tex == 'tile':                     # clay tiles: scalloped course lines every 5 rows
        cy, course = rel % 5, rel // 5
        u = (x + course * 3) % 6
        if cy == 4:
            return D if u in (0, 1, 2, 3) else B
        if cy == 3 and u == 4:
            return D
        if cy == 0 and u == 1:
            return H
    elif tex == 'slate':                  # slates: lit top edges, course lines every 4 rows
        cy, course = rel % 4, rel // 4
        u = (x + course * 3) % 6
        if cy == 3:
            return D
        if cy == 0 and u in (1, 2, 3):
            return H
        if u == 0 and cy in (1, 2):
            return D
    elif tex == 'shingle':                # wood shingles: courses every 3 rows, broken lines
        cy, course = rel % 3, rel // 3
        u = (x + course * 2) % 5
        if cy == 2 and u != 4:
            return D
        if cy == 0 and u == 1:
            return H
    elif tex == 'thatch':                 # straw: short strokes, wavy courses
        cy, course = rel % 4, rel // 4
        u = (x + course * 2) % 4
        if cy == 3 and u in (0, 1):
            return D
        if cy in (0, 1) and u == 2:
            return H if (x // 4 + course) % 2 else B
    elif tex == 'ribbed':                 # metal sheets: standing seams every 4 px
        return {0: H, 3: D}.get(x % 4, B)
    return B


def draw_hip_roof(c, x0, x1, y0, y1, ramp, tex):
    """Rounded hipped roof: a ridge beam on top, curved shoulders lit on the left and shaded on
    the right, a quiet textured face and a two-tone eave lip on the last three rows. Under snow
    the face is plain and only the lowest eave row keeps the roof's colour."""
    edge = RAMPS[ramp]['D']
    if _snowing:
        ramp, tex = 'snow', None
    rp = RAMPS[ramp]
    H, B, D = rp['H'], rp['B'], rp['D']
    b0, b1 = x0 + BEAM_IN, x1 - BEAM_IN
    c.draw_hline(b0 + 1, b1 - 1, y0, H)
    c.draw_hline(b0, b1, y0 + 1, B)
    c.draw_hline(b0, b1, y0 + 2, B)
    c.draw_hline(b0 + 1, b1, y0 + 3, D)
    c.draw_vline(b0, y0 + 1, y0 + 3, H)
    c.draw_vline(b1, y0 + 1, y0 + 2, D)
    top = y0 + 4                          # first body row: an outline under the beam
    n = y1 - top
    for y in range(top, y1 + 1):
        k = y - top
        ins = SHOULDER[k] if k < len(SHOULDER) else 0
        lx, rx = x0 + ins, x1 - ins
        for x in range(lx, rx + 1):
            if y == top and b0 <= x <= b1:
                c.put(x, y, 'O')
            else:
                c.put(x, y, pick_roof_mark(tex, k - 1, x - x0, H, B, D) if k >= 2 and y < y1 - 2 else B)
        if y < y1 - 2:                    # lit left band, shaded right band
            c.put(lx + 1, y, H)
            c.put(rx - 1, y, D)
            if k / max(1, n) < 0.55:
                c.put(lx + 2 if k < 3 else lx + 3, y, H)
                c.put(rx - 2 if k < 3 else rx - 3, y, D)
    c.draw_hline(x0, x1, y1 - 2, H)
    c.draw_hline(x0, x1, y1 - 1, B)
    c.draw_hline(x0, x1, y1, edge)
    c.put(x1, y1 - 2, B)
    c.put(x0 + 1, y1 - 1, H)
    c.put(x1, y1 - 1, D)


def draw_gable_roof(c, x0, x1, front, rise, depth, ramp, trim='C'):
    """Front-gable roof: two planes in a chevron band (lit left, shaded right) above a gable.

    `front` is the trim row at the eave corners, `rise` the apex height above it (slope 1:2) and
    `depth` the band thickness. Returns (apex column, function giving the trim row at x)."""
    rp = RAMPS['snow' if _snowing else ramp]
    H, B, D = rp['H'], rp['B'], rp['D']
    xm = (x0 + x1) // 2
    odd = (x1 - x0) % 2

    def trim_row(x):
        dist = (xm - x) if x <= xm else (x - xm - odd)
        return front - max(0, rise - dist // 2)

    for x in range(x0, x1 + 1):
        yf = trim_row(x)
        left = x <= xm
        for y in range(yf - depth, yf + 1):
            rel = yf - y
            if rel == 0:
                ch = trim
            elif rel == 1:
                ch = 'O'
            elif rel % 4 == 1:
                ch = D
            else:
                ch = B if left else D
                if left and rel % 4 == 2 and (x + rel) % 3 == 0:
                    ch = H
            c.put(x, y, ch)
    for y in range(front - rise - depth, front - rise + 1):
        c.put(xm, y, H)
        if odd:
            c.put(xm + 1, y, B)
    return xm, trim_row


def draw_flat_roof(c, x0, x1, y0, y1):
    """Flat stone roof seen from above: a light parapet around a paved deck, front face below."""
    c.fill_rect(x0, y0, x1, y1, 'K')
    c.fill_rect(x0 + 2, y0 + 2, x1 - 2, y1 - 5, 'k')
    c.fill_pattern(x0 + 2, y0 + 2, x1 - 2, y1 - 5, ['kkkkkkx', 'kkkkkkx', 'xxxxxxx'], stagger=3, oy=1)
    c.draw_hline(x0 + 2, x1 - 2, y0 + 2, 'x')                      # parapet shadow on the deck
    c.draw_vline(x0 + 2, y0 + 2, y1 - 5, 'x')
    c.draw_vline(x1, y0, y1 - 3, 'k')
    c.draw_vline(x1 - 1, y0 + 1, y1 - 4, 'k')
    c.draw_hline(x0 + 1, x1 - 1, y1 - 4, 'k')
    c.draw_hline(x0, x1, y1 - 3, 'K')                              # parapet front face
    c.draw_hline(x0, x1, y1 - 2, 'k')
    c.draw_hline(x0, x1, y1 - 1, 'k')
    c.draw_hline(x0, x1, y1, 'x')
    if _snowing:
        c.swap(x0, y0, x1, y1 - 3, SNOW_DECK)


def draw_wall(c, x0, x1, y0, y1, ramp, tex='plaster', plinth='stone'):
    """Front wall from the row under the eave (y0) to the ground row (y1)."""
    rp = RAMPS[ramp]
    H, B, D = rp['H'], rp['B'], rp['D']
    if tex == 'plaster':
        c.fill_rect(x0, y0, x1, y1, B)
    elif tex == 'clapboard':
        c.fill_pattern(x0, y0, x1, y1, ['B', 'B', 'D'], dict(B=B, D=D), oy=1)
    elif tex == 'stone':
        c.fill_pattern(x0, y0, x1, y1, ['HBBBBBD', 'BBBBBBD', 'BBBBBBD', 'DDDDDDD'], rp, stagger=3, oy=1)
    elif tex == 'vboard':
        c.fill_pattern(x0, y0, x1, y1, ['HBBD'], rp)
    elif tex == 'log':
        c.fill_pattern(x0, y0, x1, y1, ['H', 'B', 'D'], rp)
    c.draw_hline(x0, x1, y0, D)                                    # eave shadow
    c.draw_vline(x0, y0 + 1, y1, H)                                # lit left corner
    c.draw_vline(x1, y0 + 1, y1, D)                                # shaded right corner
    if plinth:
        pr = RAMPS[plinth]
        c.draw_hline(x0, x1, y1 - 2, pr['H'])
        c.fill_pattern(x0, y1 - 1, x1, y1, ['BBBBBD'], pr, stagger=3)


class Building(Sprite):
    """A standard shell: a hipped roof over a front wall, `w` tiles wide and two tiles deep."""

    def __init__(self, w_tiles, roof_rows=ROOF, overhang=2, top=0, depth=2, wall_rows=WALL, door=False):
        self.W = w_tiles * TILE
        self.H = top + roof_rows + wall_rows + 3
        self.top = top
        self.E = top + 1 + roof_rows          # eave line row
        self.g = self.H - 2                   # ground row (last wall row)
        self.wx0, self.wx1 = 1 + overhang, self.W - 2 - overhang
        super().__init__(Canvas(self.W, self.H), [w_tiles, depth], door=[self.W // 2, self.g] if door else None)

    def draw_roof(self, ramp, tex):
        draw_hip_roof(self.c, 1, self.W - 2, self.top + 1, self.E - 1, ramp, tex)
        self.c.draw_hline(self.wx0, self.wx1, self.E, 'O')

    def draw_wall(self, ramp, tex='plaster', plinth='stone'):
        draw_wall(self.c, self.wx0, self.wx1, self.E + 1, self.g, ramp, tex, plinth)

    def draw_storeys(self, ramp, tex='plaster', plinth='stone', band=('C', 'c')):
        """An upper storey over a ground storey of the standard height, with a lit cornice band
        between them, on a wall of STOREYS rows. Returns the top rows of the two storeys."""
        c, x0, x1 = self.c, self.wx0, self.wx1
        draw_wall(c, x0, x1, self.E + 1, self.g, ramp, tex, plinth)
        cy = self.E + 1 + UPPER
        c.draw_hline(x0, x1, cy, band[0])
        c.draw_hline(x0, x1, cy + 1, band[1])
        c.swap(x0, cy + 2, x1, cy + 2, SHADE)
        return self.E + 1, cy + CORNICE

    def get_door_x(self):
        return (self.W - 18) // 2

    def add_doorway(self, x=None, **kw):
        self.c.stamp(self.get_door_x() if x is None else x, self.g - DOOR_H + 1, build_doorway(**kw))

    def add_window(self, x, frame='W', y=None, sill='K', w=10, h=10):
        y = self.E + 5 if y is None else y
        self.c.stamp(x, y, build_window(frame, w, h))
        if sill:
            self.c.draw_hline(x, x + w - 1, y + h, sill)
            self.c.swap(x, y + h + 1, x + w - 1, y + h + 1, SHADE)


# ------------------------------------------------------------------ stamps
def build_doorway(inner='d', floor='w', h=DOOR_H):
    """Arched open doorway, 18 wide (16 inside), bottom on the ground row."""
    rows = ['...' + 'O' * 12 + '...',
            '.OO' + inner * 12 + 'OO.']
    rows += ['O' + inner * 16 + 'O'] * (h - 4)
    rows += ['O' + floor * 16 + 'O'] * 2
    return rows


def build_double_door(leaf='w', hi='L', lo='d', band=None, h=DOOR_H):
    """Closed double door, 18 wide (16 inside): planked leaves, optional iron bands."""
    rows = ['O' * 18]
    for i in range(1, h):
        half = hi + leaf + lo + leaf + leaf + lo + leaf + lo
        if band and i in (4, h - 5):
            half = band * 8
        if i == 1:
            half = lo * 8
        rows.append('O' + half + half + 'O')
    rows = [list(r) for r in rows]
    for r in rows[1:]:
        r[9] = 'O'
    rows[h // 2 + 1][7] = 'x' if band else 'Y'
    rows[h // 2 + 1][11] = 'x' if band else 'Y'
    return [''.join(r) for r in rows]


def build_window(frame='W', w=10, h=10):
    """Four-pane window with a glint; the frame colour is the trim."""
    f = frame
    inner = w - 2
    half = (inner - 3) // 2
    rest = inner - 3 - half
    rows = ['O' * w, 'O' + f * inner + 'O']
    mid = (h - 2) // 2 + 1
    for i in range(2, h - 2):
        if i == mid:
            rows.append('O' + f * inner + 'O')
            continue
        g = 'A' if i < mid else 'a'
        rows.append('O' + f + g * half + f + g * rest + f + 'O')
    rows.append('O' + f * inner + 'O')
    rows.append('O' * w)
    rows = [list(r) for r in rows]
    rows[2][2] = rows[2][3] = rows[3][2] = 'W'
    return [''.join(r) for r in rows]


NARROW_WINDOW = [
    'OOOOO',
    'OWAAO',
    'OAAAO',
    'OAAAO',
    'OAAAO',
    'OWWWO',
    'OaaaO',
    'OaaaO',
    'OaaaO',
    'OaaaO',
    'OOOOO',
]


def build_awning(w, c1='T', d1='t', c2='C', d2='c', h=7):
    """Striped awning seen from above: outlined top, sloped stripes, dark fold, scalloped valance."""
    rows = []
    for y in range(h):
        row = ''
        for x in range(w):
            stripe = ((x - 1) // 4) % 2
            base, dark = (c1, d1) if stripe == 0 else (c2, d2)
            if y == 0:
                row += 'O'
            elif y < h - 3:
                row += base
            elif y == h - 3:
                row += dark
            elif y == h - 2:
                row += dark if (x - 1) % 4 in (1, 2) else 'O'
            else:
                row += 'O' if (x - 1) % 4 in (1, 2) else '.'
        rows.append(row)
    rows = [list(r) for r in rows]
    for y in range(h - 1):
        rows[y][0] = rows[y][w - 1] = 'O'
    return [''.join(r) for r in rows]


# ------------------------------------------------------------------ pictograms (signs)
CROSS = [               # clinic: a GRASS-green cross on white (never a red cross)
    '..OOOOOOOOO..',
    '.OWWWWWWWWWO.',
    'OWWWWGGGWWWWO',
    'OWWWWGgGWWWWO',
    'OWWWWGGGWWWcO',
    'OWGGGGGGGGGcO',
    'OWGgGGGGGGlcO',
    'OWGGGGGGGGlcO',
    'OWWWWGGlWWWcO',
    'OWWWWGGlWWWcO',
    'OWWWWllWWWWcO',
    '.OccccccccccO',
    '..OOOOOOOOOO.',
]

BADGE = [               # police: a plain gold shield badge on a navy plate
    'OOOOOOOOOOOOO',
    'ONNNNNNNNNNNO',
    'ONNYNNNNNYNnO',
    'ONNYYYYYYYNnO',
    'ONNYWYYYYyNnO',
    'ONNYWYyYYyNnO',
    'ONNYYyYyYyNnO',
    'ONNYYYyYYyNnO',
    'ONNNYYYYyNNnO',
    'ONNNNYYyNNNnO',
    'ONNNNNyNNNNnO',
    'OnnnnnnnnnnnO',
    'OOOOOOOOOOOOO',
]

COIN = [                # shops: a gold coin (the plan's civic signal for shops)
    '...OOOOO...',
    '..OYYYYYO..',
    '.OYWWYYYyO.',
    'OYWYYYYYyyO',
    'OYWYYyYYyyO',
    'OYYYyYyYyyO',
    'OYYYYyYYyyO',
    'OYYYYYYyyyO',
    '.OYYyyyyyO.',
    '..OyyyyyO..',
    '...OOOOO...',
]

COIN_SMALL = [
    '.OOO.',
    'OYWYO',
    'OYYyO',
    'OyyyO',
    '.OOO.',
]

CLOCK = [               # town hall: a clock face
    '..OOOOO..',
    '.OWCCCCO.',
    'OWCCdCCcO',
    'OCCCdCCcO',
    'OCCCdddcO',
    'OCCCCCCcO',
    'OCCCCCCcO',
    '.OcccccO.',
    '..OOOOO..',
]

SCROLL = [              # records office: a rolled scroll of records
    '.OOO.......OOO.',
    'OLwdOOOOOOOLwdO',
    'OLwdCCCCCCCLwdO',
    'OLwdCxxxxCCLwdO',
    'OLwdCCCCCCcLwdO',
    'OLwdCxxxxxcLwdO',
    'OLwdCCCCCccLwdO',
    'OLwdOOOOOOOLwdO',
    '.OOO.......OOO.',
]

SCALES = [              # courthouse: balance scales
    '......x......',
    '.xxxxxxxxxxx.',
    '.x...xx....x.',
    'x.x..xx...x.x',
    'x.x..xx...x.x',
    'xxx..xx...xxx',
    '.....xx......',
    '...xxxxxx....',
]

CUPOLA = [              # school: an open bell cupola (the bell is the pictogram)
    '.......O.......',
    '......ORO......',
    '.....ORRrO.....',
    '....ORRRRrO....',
    '...ORSRRRrrO...',
    '..ORSRRRRRrrO..',
    '.ORRRRRRRRRrrO.',
    'OSSSSSSSSSSSSsO',
    'OrrrrrrrrrrrrrO',
    '.OWCOdddddOcxO.',
    '.OWCOddYddOcxO.',
    '.OWCOdYYydOcxO.',
    '.OWCOdYWydOcxO.',
    '.OWCOYYYyyOcxO.',
    '.OWCOddyddOcxO.',
    'OCCCCCCCCCCCCcO',
    'OCcCCcCCcCCcCcO',
    'OccccccccccccxO',
]


# ------------------------------------------------------------------ props
CRATE = [
    'OOOOOOOOOO',
    'OLLLLLLLwO',
    'OwwwwwwwdO',
    'OOOOOOOOOO',
    'OLwwddwwdO',
    'OLwdwwdwdO',
    'OLdwwwwddO',
    'OLwdwwdwdO',
    'OLwwddwwdO',
    'OOOOOOOOOO',
]

SACK = [
    '..OOOO..',
    '.OsSSsO.',
    '..OsSO..',
    '.OSCCSO.',
    'OSCCCCsO',
    'OSCWCCsO',
    'OSCCCSsO',
    'OsSSSssO',
    '.OOOOOO.',
]

BARREL = [
    '.OOOOOO.',
    'OLwwwwdO',
    'OdLLLwdO',
    'OxxxxxxO',
    'OLwwwwdO',
    'OLwwwwdO',
    'OxxxxxxO',
    'OLwwwwdO',
    '.OOOOOO.',
]

JAR = [
    '.OOOO.',
    'OSRRrO',
    '.ORrO.',
    'OSRRrO',
    'ORRRrO',
    'ORRrrO',
    '.OrrO.',
    '..OO..',
]

POT = [
    '.OOOOO.',
    'OsSSSsO',
    '.OsssO.',
    'ORRRRrO',
    'OSRRRrO',
    'ORRRrrO',
    '.OrrrO.',
    '..OOO..',
]

LOG_END = [
    '.OOO.',
    'OSLSO',
    'OLdLO',
    'OSLSO',
    '.OOO.',
]

HAY = [
    '.OOOOOOOO.',
    'OSCSSSCSsO',
    'OSSsSSSssO',
    'OOOOOOOOOO',
    'OSSSsSSSsO',
    'OCSSsSCSsO',
    'OSSSsSSssO',
    'OsssssssO.',
    '.OOOOOOO..',
]

CRATE_FISH = [
    '.OKOKOWO.',
    'OKWkKWkKO',
    'OkKKkKKkO',
    'OOOOOOOOO',
    'OLwwwwwdO',
    'OOOOOOOOO',
]

PICK = [                # a pick stood on its head, handle up
    '..OOOO..',
    '..OLwO..',
    '..OLwO..',
    '..OLwO..',
    '..OLwO..',
    '..OLwO..',
    'OOOLwOOO',
    'OKKKKkxO',
    'OOOOOOOO',
]

SHOVEL = [
    '.OOO.',
    'OLLwO',
    '.OwO.',
    '.OwO.',
    '.OwO.',
    '.OwO.',
    '.OwO.',
    'OKKkO',
    'OKkxO',
    'OkkxO',
    '.OxO.',
    '..O..',
]

WORKBENCH = [           # a joiner's bench: a plane and shavings on top, a vice at one end
    '...OOOOO..........',
    '...OKKkO..CC......',
    'OOOOOOOOOOOOOOOOOO',
    'OLLLLLLLLLLLLLLLwO',
    'OwwwwwwwwwwwwwwwdO',
    'OOOOOOOOOOOOOOOOOO',
    '.OdO..........OdO.',
    '.OdO..........OdO.',
    '.OdO..........OdO.',
    '.OOO..........OOO.',
]

BUCKET = [
    'OOOOOO',
    'OAAAAO',
    'OLwwdO',
    'OxxxxO',
    'OLwwdO',
    '.OOOO.',
]

SMOKE = [               # a little smoke in CREAM_D: two puffs drifting up and to the right
    '....Cc.',
    '...CCcc',
    '...Cccc',
    '.CC.cc.',
    'CCcc...',
    'Ccccc..',
    '.ccc...',
]

SAWHORSE = [
    'OOOOOOOOOOOOOOO',
    'OSLLLLLLLLLLLwO',
    'OLwwwwwwwwwwwdO',
    'OOOOOOOOOOOOOOO',
    '.OwO.......OwO.',
    'OwOwO.....OwOwO',
    'OwOwO.....OwOwO',
    'OwOwO.....OwOwO',
    'OOOOO.....OOOOO',
]


def log_pile(tiers):
    """A pile of log ends, bottom tier first, sharing outlines between neighbours."""
    n = len(tiers)
    c = Canvas(4 * tiers[0] + 1, 4 * n + 1)
    for t, count in enumerate(tiers):
        for i in range(count):
            c.stamp(4 * i + 2 * t, 4 * (n - 1 - t), LOG_END)
    return c.get_rows()


# ------------------------------------------------------------------ civic
def draw_clinic():
    b = Building(4)
    c = b.c
    E, dx = b.E, b.get_door_x()
    b.draw_roof('green', 'shingle')
    b.draw_wall('cream')
    b.add_doorway()
    for x in (b.wx0 + 5, b.wx1 - 14):
        b.add_window(x, sill=None)
        c.stamp_prop(x - 1, E + 14, FLOWER_BOX)
    c.stamp_prop((b.W - 13) // 2, E - 10, CROSS)
    draw_hood(c, dx - 4, E + 1, 26, 'green')                       # the large clinic's entrance canopy, small
    draw_posts(c, (dx - 3, dx + 17), E + 6, b.g)
    return b


def draw_police():
    b = Building(4)
    c = b.c
    b.draw_roof('slate', 'slate')
    b.draw_wall('cream')
    c.draw_hline(b.wx0, b.wx1, b.E + 1, 'n')                       # navy beam under the eave
    c.draw_hline(b.wx0, b.wx1, b.E + 2, 'N')
    for x0 in (b.wx0, b.wx1 - 2):                             # navy corner posts
        c.fill_rect(x0, b.E + 1, x0 + 1, b.g, 'N')
        c.draw_vline(x0 + 2, b.E + 3, b.g, 'n')
    c.draw_vline(b.wx0, b.E + 2, b.g, 'K')
    c.draw_vline(b.wx1, b.E + 1, b.g, 'n')
    dx = b.get_door_x()
    c.fill_rect(dx - 1, b.g - DOOR_H, dx + 18, b.g, 'N')           # navy door frame
    c.draw_vline(dx + 18, b.g - DOOR_H + 1, b.g, 'n')
    b.add_doorway()
    b.add_window(b.wx0 + 6, 'N', sill='W')
    b.add_window(b.wx1 - 15, 'N', sill='W')
    c.stand_prop(b.wx0 + 5, BENCH)
    c.stamp_prop((b.W - 13) // 2, b.E - 10, BADGE)
    return b


def draw_school():
    b = Building(4, top=13)
    c = b.c
    E, dx = b.E, b.get_door_x()
    b.draw_roof('terracotta', 'tile')
    b.draw_wall('cream', 'clapboard')
    b.add_doorway()
    for x in (b.wx0 + 2, b.wx1 - 14):                         # classroom windows, as on the large school
        c.stamp(x, E + 3, build_class_window(2))
        c.draw_hline(x, x + 12, E + 16, 'L')
        c.swap(x, E + 17, x + 12, E + 17, SHADE)
    c.stamp_prop(b.W // 2 - 7, b.top + 4 - len(CUPOLA) + 1, CUPOLA)
    draw_hood(c, dx - 4, E + 1, 26, 'terracotta')
    draw_posts(c, (dx - 3, dx + 17), E + 6, b.g)
    return b


def draw_town_hall():
    b = Building(5, top=12)
    c = b.c
    b.draw_roof('terracotta', 'tile')
    b.draw_wall('sand')
    W = b.W
    tx0, tx1 = W // 2 - 10, W // 2 + 9                        # clock tower, front centre
    for i in range(9):                                        # slate pyramid roof
        y = 1 + i
        x0, x1 = W // 2 - 1 - i - (i > 0), W // 2 + i + (i > 0)
        c.draw_hline(x0, x1, y, 'x' if i == 8 else 'k')
        c.put(x0, y, 'K')
        c.put(x0 + 1, y, 'K')
        c.put(x1, y, 'x')
    if _snowing:
        c.swap(0, 1, W - 1, 8, SNOW_DECK)
    c.draw_hline(tx0 - 1, tx1 + 1, 10, 'O')
    c.draw_hline(tx0 - 1, tx1 + 1, 11, 'C')                        # cornice
    c.draw_hline(tx0 - 1, tx1 + 1, 12, 's')
    c.draw_hline(tx0 - 1, tx1 + 1, 13, 'O')
    c.fill_rect(tx0, 14, tx1, b.E - 1, 'S')
    c.draw_vline(tx0 - 1, 14, b.E - 1, 'O')
    c.draw_vline(tx1 + 1, 14, b.E - 1, 'O')
    c.draw_vline(tx0, 14, b.E - 1, 'C')
    c.draw_vline(tx1, 14, b.E - 1, 's')
    c.draw_hline(tx0, tx1, 14, 's')
    c.stamp(W // 2 - 5, 16, CLOCK)
    c.stamp(W // 2 - 3, 27, ['OOOOOO', 'OddddO', 'OwwwwO', 'OddddO', 'OwwwwO', 'OddddO', 'OOOOOO'])
    c.draw_hline(tx0, tx1, b.E - 2, 'C')                           # band where tower meets facade
    c.draw_hline(tx0, tx1, b.E - 1, 's')
    dx = b.get_door_x()                                           # stone surround on the entrance
    c.fill_rect(dx - 2, b.g - DOOR_H - 1, dx + 19, b.g, 'K')
    c.draw_vline(dx + 19, b.g - DOOR_H, b.g, 'k')
    c.draw_vline(dx + 18, b.g - DOOR_H + 1, b.g, 'k')
    b.add_doorway()
    for x in (b.wx0 + 5, b.wx0 + 17, b.wx1 - 26, b.wx1 - 14):
        b.add_window(x, 'C', sill=None)
        c.stamp_prop(x - 1, b.E + 14, FLOWER_BOX)
    draw_quoins(c, b.wx0, b.E + 1, b.g - 3)
    draw_quoins(c, b.wx1, b.E + 1, b.g - 3, right=True)
    draw_front_steps(c, dx - 3, dx + 20, b.g, 2)
    return b


def draw_records_office():
    b = Building(4)
    c = b.c
    dx = b.get_door_x()
    b.draw_roof('shingle', 'shingle')
    b.draw_wall('stone', 'stone', plinth=None)
    c.draw_hline(dx + 2, dx + 15, b.g - DOOR_H, 'K')               # stone lintel over the door
    b.add_doorway()
    c.stamp_prop(dx + 18, b.E + 6, LANTERN)
    for x in (b.wx0 + 5, b.wx1 - 14):
        b.add_window(x, 'w', sill='K')
        for yy, row in ((b.E + 7, 'VSaTSV'), (b.E + 11, 'aTSVaS')):   # shelves of records
            for i, ch in enumerate(row):
                xx = x + 2 + i + (1 if i >= 3 else 0)
                for dy in (0, 1):
                    if c.get(xx, yy + dy) in 'Aa':
                        c.put(xx, yy + dy, ch)
    c.stamp_prop((b.W - 15) // 2, b.E - 7, SCROLL)
    return b


def draw_portico(c, px0, px1, E, g, columns, pict, rise):
    """A pediment with its pictogram over an entablature on plain columns, and steps across the
    front; the pediment rises `rise` rows at a slope of 1:2."""
    xm = (px0 + px1) // 2
    for x in range(px0, px1 + 1):
        dist = (xm - x) if x <= xm else (x - xm - 1)
        yt = E - 3 - max(0, rise - dist // 2)
        c.draw_vline(x, yt + 1, E - 3, 'C')
        c.put(x, yt, 'O')
        c.put(x, yt + 1, 'W' if x <= xm else 'c')
    c.stamp(xm - len(pict[0]) // 2, E - 5 - len(pict), pict)
    for row, ch in enumerate('OWCcO'):                        # entablature
        c.draw_hline(px0 - 1, px1 + 1, E - 2 + row, ch)
    for cx in columns:
        c.draw_hline(cx - 1, cx + 5, E + 3, 'W')
        c.draw_hline(cx - 1, cx + 5, E + 4, 'O')
        for y in range(E + 5, g - 2):                         # fluted shafts
            c.stamp(cx - 1, y, ['OWCcCcO'])
        c.draw_hline(cx - 1, cx + 5, g - 3, 'K')
    c.draw_hline(px0 - 2, px1 + 2, g - 2, 'O')                     # steps
    c.draw_hline(px0 - 2, px1 + 2, g - 1, 'K')
    c.draw_hline(px0 - 3, px1 + 3, g, 'k')
    c.put(px0 - 3, g, 'K')


def draw_courthouse():
    b = Building(5)
    c = b.c
    W, E, g = b.W, b.E, b.g
    b.draw_roof('slate', 'slate')
    draw_wall(c, b.wx0, b.wx1, E + 1, g, 'cream', plinth=None)
    c.fill_rect(9, E + 1, W - 10, g - 3, 'c')                      # wall in the portico's shade
    c.draw_hline(9, W - 10, E + 3, 'S')
    c.stamp(W // 2 - 9, g - 3 - DOOR_H + 1, build_doorway())        # doorway on the top step
    for x in (17, W - 22):                                    # narrow windows between columns
        c.stamp(x, E + 8, NARROW_WINDOW)
    draw_portico(c, 7, W - 8, E, g, (10, 24, 51, 65), SCALES, 13)
    return b


def draw_jail():
    b = Building(4)
    c = b.c
    draw_flat_roof(c, 2, b.W - 3, 1, b.E - 1)
    c.draw_hline(b.wx0, b.wx1, b.E, 'O')
    b.draw_wall('stone', 'stone', plinth=None)
    dx = b.get_door_x()
    c.draw_hline(dx, dx + 17, b.g - DOOR_H, 'K')                   # stone lintel
    c.stamp(dx, b.g - DOOR_H + 1, build_double_door(band='x'))
    c.stamp_prop(dx + 18, b.E + 5, LANTERN)
    for x in (b.wx0 + 6, b.wx1 - 13):                         # small high barred windows
        c.stamp(x, b.E + 4, ['OOOOOOOO', 'OkdkdkdO', 'OkdkdkdO', 'OkdkdkdO', 'OOOOOOOO'])
        c.draw_hline(x, x + 7, b.E + 9, 'K')
    return b


# ------------------------------------------------------------------ commerce
def draw_shop():
    b = Building(4)
    c = b.c
    b.draw_roof('terracotta', 'tile')
    b.draw_wall('sand')
    dx = b.wx1 - 21
    b.add_doorway(dx)
    c.stamp(b.wx0 + 3, b.E + 8, build_window('w', w=22, h=11))
    for row, goods in ((b.E + 16, 'VVSSGGaaVS'), (b.E + 12, 'YiRSPiYRSi')):   # goods on two shelves
        for i, ch in enumerate(goods):
            c.put(b.wx0 + 5 + i * 2, row, ch)
            c.put(b.wx0 + 6 + i * 2, row, ch)
    c.draw_hline(b.wx0 + 3, b.wx0 + 24, b.E + 19, 'C')
    c.stamp_prop(b.wx0 - 2, b.E, build_awning(b.wx1 - b.wx0 + 5))
    c.swap(b.wx0, b.E + 7, b.wx1, b.E + 7, SHADE)             # awning shadow on the wall
    c.stamp_prop(b.wx0 + 26, b.E + 9, LANTERN)
    c.stamp_prop(dx + 4, b.E - 12, COIN)
    return b


CRATE_APPLES = [
    '.OVOVOVO.',
    'OVPVVPVVO',
    'OVVrVVrrO',
    'OOOOOOOOO',
    'OLwwwwwdO',
    'OOOOOOOOO',
]
CRATE_GREENS = [
    '.OgOGOgO.',
    'OGgGGgGlO',
    'OGGlGGllO',
    'OOOOOOOOO',
    'OLwwwwwdO',
    'OOOOOOOOO',
]
CRATE_BREAD = [
    '.OOOOOOO.',
    'OSCSSCSsO',
    'OssSssSsO',
    'OOOOOOOOO',
    'OLwwwwwdO',
    'OOOOOOOOO',
]


def draw_stall_frame(c):
    """A market stall's counter, front posts and striped canopy on its canvas; returns the counter's top row."""
    W, H = c.w, c.h
    g = H - 2
    ct = g - 12                                                # counter top row
    c.fill_rect(2, ct, W - 3, ct + 2, 'L')
    c.draw_hline(2, W - 3, ct, 'S')
    c.draw_hline(2, W - 3, ct + 3, 'O')
    c.fill_pattern(2, ct + 4, W - 3, g, ['wwwwwwwwwwwd', 'wwwwwwwwwwwd', 'dddddddddddd'], stagger=4)
    c.draw_vline(2, ct + 4, g, 'L')
    c.draw_vline(W - 3, ct + 4, g, 'd')
    for px in (3, W - 6):                                      # front posts
        c.stamp_prop(px - 1, 14, ['OLdO'] * (ct - 14))
    c.fill_pattern(2, 1, W - 3, 10, ['TTTTCCCC'], ox=2)                # canopy, lighter at the back
    c.swap(2, 1, W - 3, 3, {'T': 'g', 'C': 'W'})
    c.swap(2, 1, W - 3, 1, {'g': 'T', 'W': 'C'})
    c.stamp_prop(1, 7, build_awning(W - 2, h=7))
    c.fill_pattern(2, 7, W - 3, 7, ['TTTTCCCC'], ox=2)
    return ct


def draw_market_stall(open_=True):
    W, H = 48, 48
    c = Canvas(W, H)
    ct = draw_stall_frame(c)
    if open_:
        for x, crate in ((5, CRATE_APPLES), (17, CRATE_GREENS), (29, CRATE_BREAD)):
            c.stamp_prop(x, ct - 5, crate)
        c.stamp_prop(39, ct - 7, POT)
        c.draw_vline(W // 2, 14, 15, 'x')                           # coin sign on a short chain
        c.stamp_prop(W // 2 - 2, 16, COIN_SMALL)
        c.draw_vline(8, 14, 15, 'w')                                # a string of onions from the canopy
        c.stamp_prop(6, 16, ['.OO.', 'OSCO', 'OSsO', '.OO.', 'OSCO', 'OSsO', '.OO.'])
    else:
        c.fill_pattern(3, 13, W - 4, ct - 1, ['TTTTCCCC'], ox=1)       # canvas let down over the front
        c.swap(3, ct - 3, W - 4, ct - 1, {'T': 't', 'C': 'c'})
        c.swap(3, 13, W - 4, 13, {'T': 't', 'C': 'c'})
        c.draw_vline(2, 13, ct - 1, 't')
        c.draw_vline(W - 3, 13, ct - 1, 'c')
        for x in (12, W // 2, W - 13):                         # ties
            c.draw_vline(x, ct - 6, ct - 5, 'd')
        c.draw_vline(W // 2, 14, 15, 'x')                           # the sign stays up while the stall is shut
        c.stamp_prop(W // 2 - 2, 16, COIN_SMALL)
    return Sprite(c, [3, 2])


def draw_big_doors(c, x0, y_ground, w, leaf='w', hi='L', lo='d', brace='L'):
    """Wide double doors with X braces, bottom on the ground row; w includes the outline."""
    h = DOOR_H
    c.fill_rect(x0, y_ground - h + 1, x0 + w - 1, y_ground, 'O')
    c.fill_rect(x0 + 1, y_ground - h + 2, x0 + w - 2, y_ground, leaf)
    mid = x0 + w // 2
    c.draw_vline(mid, y_ground - h + 2, y_ground, 'O')
    for (a, b) in ((x0 + 1, mid - 1), (mid + 1, x0 + w - 2)):
        c.draw_hline(a, b, y_ground - h + 2, lo)
        c.draw_vline(a, y_ground - h + 3, y_ground, hi)
        span = b - a
        for i in range(h - 3):
            y = y_ground - h + 3 + i
            t = i / (h - 4)
            c.put(a + round(t * span), y, brace)
            c.put(b - round(t * span), y, brace)
    return mid


def draw_warehouse():
    b = Building(4)
    c = b.c
    b.draw_roof('slate', 'ribbed')
    b.draw_wall('wood', 'vboard', plinth=None)
    draw_big_doors(c, b.W // 2 - 13, b.g, 26)
    c.draw_hline(b.W // 2 - 14, b.W // 2 + 13, b.g - DOOR_H, 'x')  # door rail
    draw_gablet(c, b.W // 2 - 10, 2, 20, LOFT_CRATES, 'slate')     # a loft over the doors, with its hoist
    c.stamp_prop(b.W // 2 - 2, 8, ['OOOO', 'OLwO', 'OwdO', 'OOOO'])
    c.draw_vline(b.W // 2, 12, 21, 'S')
    c.stamp_prop(b.W // 2 - 2, 22, ['.OOO.', 'OxkxO', '.OkO.', '..O..'])
    c.stand_prop(b.wx0 + 1, SACK)
    c.stand_prop(b.wx0 + 7, SACK)
    c.stamp_prop(b.wx0 + 3, b.H - 15, SACK)
    c.stand_prop(b.wx1 - 17, BARREL)
    c.stand_prop(b.wx1 - 10, CRATE)
    c.stamp_prop(b.wx1 - 10, b.H - 19, CRATE)
    return b


# ------------------------------------------------------------------ workplaces
def draw_farm():
    W, H = 80, 60
    c = Canvas(W, H)
    g = H - 2
    bx0, bx1 = 1, 54                                          # barn with a front gable
    front = g - WALL
    xm, trim_row = draw_gable_roof(c, bx0, bx1, front, 13, 15, 'slate', trim='C')
    for x in range(bx0 + 2, bx1 - 1):                         # gable wall
        c.draw_vline(x, trim_row(x) + 1, front, 'V')
        if x > xm:
            c.put(x, trim_row(x) + 1, 'r')
    draw_wall(c, bx0 + 2, bx1 - 2, front + 1, g, 'red', 'vboard', plinth=None)
    c.draw_hline(bx0 + 2, bx1 - 2, front + 1, 'C')
    c.draw_hline(bx0 + 2, bx1 - 2, front + 2, 'r')
    c.stamp(xm - 3, front - 8, ['OOOOOOOO', 'OCCCCCCO', 'OCddddCO', 'OCdSSdCO', 'OCSSSSCO', 'OCCCCCCO',
                                'OOOOOOOO'])
    draw_big_doors(c, xm - 10, g, 22, leaf='r', hi='V', lo='r', brace='C')
    c.stand_prop(xm + 11, HAY)                                    # hay against the doors' frame
    c.stamp_prop(xm + 13, H - 15, HAY[:7] + ['.OOOOOOO..'])
    c.stand_prop(bx0 + 3, BUCKET)
    sx0, sx1 = 58, 77                                         # silo
    c.fill_rect(sx0, 9, sx1, g, 'K')
    for y in range(9, g + 1):
        band = (y - 9) % 6 == 5
        if band:
            c.draw_hline(sx0, sx1, y, 'k')
        c.put(sx0, y, 'W')
        c.put(sx0 + 1, y, 'C')
        c.put(sx1, y, 'x')
        c.put(sx1 - 1, y, 'k')
        c.put(sx1 - 2, y, 'x' if band else 'k')
    c.stamp_prop(sx0, 1, [
        '......OOOOOOOO......',
        '....OOrRRRRRRrOO....',
        '...ORRSRRRRRRRrrO...',
        '..ORSRRRRRRRRRRrrO..',
        '.ORSRRRRRRRRRRRRrrO.',
        '.ORRRRRRRRRRRRRRRrO.',
        'ORRRRRRRRRRRRRRRRrrO',
        'OrrrrrrrrrrrrrrrrrrO',
        'OOOOOOOOOOOOOOOOOOOO',
    ])
    c.stamp(sx0 + 7, 24, ['OOOOOO', 'OddddO', 'OddddO', 'OOOOOO'])
    c.draw_vline(sx0 + 9, 30, g - 1, 'x')                          # ladder
    c.draw_vline(sx0 + 11, 30, g - 1, 'x')
    for y in range(31, g - 1, 3):
        c.put(sx0 + 10, y, 'x')
    c.stand_prop(sx0 + 1, SACK)
    c.stand_prop(sx0 + 12, SACK)
    return Sprite(c, [5, 2])


def draw_pasture():
    b = Building(4, roof_rows=20)
    c = b.c
    b.draw_roof('thatch', 'thatch')
    b.draw_wall('wood', 'log', plinth=None)
    ox0, ox1 = b.wx0 + 3, b.wx0 + 30                          # open front, hay inside
    c.fill_rect(ox0, b.g - DOOR_H + 1, ox1, b.g, 'O')
    c.fill_rect(ox0 + 1, b.g - DOOR_H + 2, ox1 - 1, b.g, 'd')
    c.draw_hline(ox0 + 1, ox1 - 1, b.g - DOOR_H + 2, 'n')
    c.stamp_prop(ox0 + 7, b.g - 14, HAY[:7] + ['.OOOOOOO..'])
    c.stand_prop(ox0 + 2, HAY)
    c.stand_prop(ox0 + 13, HAY)
    c.draw_vline(ox1 - 4, b.g - DOOR_H + 3, b.g - DOOR_H + 4, 'x')   # a lamp hung in the shelter
    c.stamp_prop(ox1 - 6, b.g - DOOR_H + 5, LANTERN)
    fx0, fx1 = ox1 + 1, b.wx1                                 # paddock fence: rails and posts
    for y in (b.g - 11, b.g - 7):
        c.draw_hline(fx0, fx1, y - 1, 'O')
        c.draw_hline(fx0, fx1, y, 'C')
        c.draw_hline(fx0, fx1, y + 1, 'S')
        c.draw_hline(fx0, fx1, y + 2, 'O')
    for x in (fx0 + 2, fx0 + 11, fx1 - 4):
        c.stand_prop(x, ['OOOO'] + ['OCsO'] * 13 + ['OOOO'])
    c.stand_prop(fx0 + 3, ['OOOOOOOOOOOOOOOO', 'OLAAAAAAAAAAAAwO', 'OwwwwwwwwwwwwwdO', 'OddddddddddddddO',
                           'OOOOOOOOOOOOOOOO'])                    # water trough
    return b


def build_boat_rows():
    """A rowing boat seen from above, bow up: lit left gunwale, two thwarts, oars shipped."""
    prof = [1, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 4, 4, 3]
    w, cx = 15, 7
    rows = []
    for r, hw in enumerate(prof):
        row = ['.'] * w
        for x in range(cx - hw, cx + hw + 1):
            d = x - cx
            if abs(d) == hw or r in (0, len(prof) - 1):
                ch = 'L' if d < 0 else 'w'
            elif abs(d) == hw - 1:
                ch = 'w' if d < 0 else 'd'
            else:
                ch = 'L' if r in (6, 11) else 'd'
            row[x] = ch
        if r == 8:                                            # oar blades out over the water
            row[cx - hw - 1] = row[cx + hw + 1] = 'L'
        rows.append(''.join(row))
    return rows


def draw_dock():
    W, H = 64, 66
    c = Canvas(W, H)
    hx0, hx1 = 1, 34                                          # fish hut on the bank
    E = 17
    g = E + WALL
    shore = g + 5                                             # first water row
    draw_hip_roof(c, hx0, hx1, 1, E - 1, 'shingle', 'shingle')
    c.draw_hline(hx0 + 2, hx1 - 2, E, 'O')
    draw_wall(c, hx0 + 2, hx1 - 2, E + 1, g, 'wood', 'log', plinth=None)
    c.stamp(hx0 + 4, g - DOOR_H + 1, build_doorway())
    c.stamp(hx1 - 9, E + 4, ['OOOOOO', 'OwwwwO', 'OAAWAO', 'OaaaaO', 'OwwwwO', 'OOOOOO'])
    for x in (hx1 - 9, hx1 - 6):                              # fish drying by the door
        c.stamp(x, E + 11, ['.O.', 'OKO', 'OkO', 'OxO', '.O.'])
    px0, px1 = 40, 53                                         # pier: planks across, pilings
    pend = H - 7
    for y in range(g - 3, pend + 1):
        k = (y - g) % 3
        c.draw_hline(px0, px1, y, 'L' if k == 0 else 'w' if k == 1 else 'd')
    c.draw_vline(px0, g - 3, pend, 'L')
    c.draw_vline(px1, g - 3, pend, 'd')
    c.draw_hline(px0, px1, pend + 1, 'O')                          # deck edge facing the viewer
    c.draw_hline(px0, px1, pend + 2, 'w')
    c.draw_hline(px0, px1, pend + 3, 'd')
    for x in (px0 + 1, px1 - 2):
        c.fill_rect(x, pend + 4, x + 1, pend + 5, 'd')
        c.put(x, pend + 4, 'w')
    for y in range(shore + 2, pend - 1, 7):                   # side pilings in the water
        c.fill_rect(px1 + 1, y, px1 + 2, y + 2, 'd')
        c.put(px1 + 1, y, 'w')
    c.stamp_prop(px0 + 2, g - 4, CRATE_FISH)
    c.stamp_prop(px1 - 5, pend - 16, LANTERN)                       # a lamp on a post at the pier's end
    c.stamp_prop(px1 - 4, pend - 10, ['OwdO'] * 9)
    bx, by = 23, shore + 3                                    # rowing boat beside the pier
    c.stamp(bx, by, build_boat_rows())
    c.draw_hline(bx + 13, px0 - 1, by + 7, 'S')                    # mooring rope
    c.stamp(px0 + 1, by + 5, ['OOOO', 'OKxO', 'OxxO', 'OOOO'])  # bollard
    water = []                                                # unoutlined, so it merges with water tiles
    for y in range(shore, H):
        row = ''
        for x in range(W):
            edge = x < 1 or x > W - 2 or (y == shore and (x < 4 or x > W - 5))
            row += '.' if edge else 'a'
        water.append(row)
    rip = [list(r) for r in water]
    for (x, y) in ((4, shore + 3), (12, shore + 9), (5, shore + 15), (57, shore + 4),
                   (56, shore + 13), (24, H - 3), (44, H - 1)):
        for dx in range(3):
            rip[y - shore][x + dx] = 'A'
    for x in (px0, px0 + 3, px1 - 3, px1):                    # ripples at the pilings
        rip[pend + 6 - shore][x] = 'A'
    c.under.append((0, shore, [''.join(r) for r in rip]))
    return Sprite(c, [4, 2], anchor=(W // 2, g + 1))


def draw_lumber_camp():
    W, H = 80, 46
    c = Canvas(W, H)
    g = H - 2
    draw_hip_roof(c, 1, 38, 1, 18, 'shingle', 'shingle')            # open shed on posts
    c.draw_hline(3, 36, 19, 'O')
    c.fill_rect(3, 20, 36, g, 'd')
    c.draw_hline(3, 36, 20, 'n')
    for px in (3, 34):
        c.draw_vline(px, 20, g, 'L')
        c.draw_vline(px + 1, 20, g, 'w')
        c.draw_vline(px + 2, 20, g, 'O')
    c.draw_vline(36, 20, g, 'w')
    c.draw_vline(35, 20, g, 'L')
    c.draw_vline(34, 20, g, 'O')
    c.draw_hline(10, 28, 23, 'K')                                  # a two-man saw hung on the back wall
    for x in range(11, 28, 2):
        c.put(x, 24, 'k')
    c.draw_vline(9, 21, 25, 'L')
    c.draw_vline(29, 21, 25, 'L')
    for y in range(g - 11, g, 4):                             # stacked boards
        c.draw_hline(7, 31, y, 'O')
        c.draw_hline(7, 31, y + 1, 'S')
        c.draw_hline(7, 31, y + 2, 's')
        c.put(31, y + 1, 'L')
        c.put(31, y + 2, 'w')
    c.stand_prop(42, SAWHORSE)
    c.draw_hline(40, 58, H - 11, 'L')                              # a log across the trestle,
    c.draw_hline(40, 58, H - 10, 'w')                              # overhanging both ends evenly
    c.draw_hline(40, 58, H - 9, 'd')
    for x in range(42, 57, 4):
        c.put(x, H - 10, 'd')
    c.stand_prop(60, log_pile([4, 3, 2, 1]))
    return Sprite(c, [5, 2])


def _is_in_rounded_rect(x, y, box):
    x0, y0, x1, y1, r = box
    if not (x0 <= x <= x1 and y0 <= y <= y1):
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r + r


def draw_quarry():
    W, H = 64, 46
    c = Canvas(W, H)
    g = H - 2
    levels = [(1, 7, 44, g, 7), (4, 9, 41, g - 2, 6), (8, 16, 37, g - 4, 5), (12, 23, 33, g - 6, 4)]
    for y in range(H):
        for x in range(W):
            lv = max((i for i, box in enumerate(levels) if _is_in_rounded_rect(x, y, box)), default=-1)
            if lv == 0 and not _is_in_rounded_rect(x, y, (2, 8, 43, g - 1, 7)) and hash_xy(x, y) % 3 == 0:
                continue                                      # ragged outer edge
            if lv < 0:
                continue
            if lv == 0:                                       # dirt rim around the pit
                ch = 'S' if hash_xy(x, y) % 9 == 0 else 's'
            elif lv == 3:                                     # pit floor
                ch = 'k' if hash_xy(x, y) % 11 == 0 else 'x'
            else:
                top = min(yy for yy in range(H) if _is_in_rounded_rect(x, yy, levels[lv]))
                nxt = levels[lv + 1]
                if y <= top + 1:
                    ch = 'K'                                  # ledge edge, lit
                elif nxt[0] <= x <= nxt[2] and y < nxt[1]:
                    ch = 'x' if (y - top) % 3 == 0 or (x + y) % 7 == 0 else 'k'   # far face
                elif x < nxt[0]:
                    ch = 'x'                                  # left face, in shade
                else:
                    ch = 'K'                                  # right face and near ledge, lit
            c.put(x, y, ch)
    for lv in (1, 2, 3):                                      # drop edges
        for x in range(W):
            ys = [yy for yy in range(H) if _is_in_rounded_rect(x, yy, levels[lv])]
            if ys:
                c.put(x, ys[0], 'O')
    for (x, y) in ((15, 31), (24, 34), (29, 29), (18, 36)):    # rubble
        c.stamp(x, y, ['.O.', 'OKO', '.O.'])
    blk = ['OOOOOOOOO', 'OKKKKKKkO', 'OkkkkkkxO', 'OOOOOOOOO', 'OKkkkkkxO', 'OkkkkkkxO', 'OkkkkkxxO',
           'OOOOOOOOO']
    c.stand_prop(47, blk)                                         # cut blocks at the rim
    c.stand_prop(55, blk[:5] + blk[4:])                           # a taller block staggers the seams
    c.stamp_prop(47, H - 15, blk)
    c.stamp_prop(56, H - 25, PICK)                                  # a pick left on the blocks
    for y in range(2, 16):                                    # hoist: post on the far rim, boom over the pit
        c.put(40, y, 'L')
        c.put(41, y, 'w')
    c.draw_hline(21, 41, 2, 'L')
    c.draw_hline(21, 41, 3, 'w')
    for i in range(5):                                        # brace
        c.put(39 - i, 4 + i, 'w')
    c.draw_vline(22, 4, 26, 'S')                                   # rope down to a hanging block
    c.stamp(19, 27, ['OOOOOOO', 'OKKKKkO', 'OkkkkxO', 'OOOOOOO'])
    return Sprite(c, [4, 2])


def draw_mine():
    W, H = 64, 50
    c = Canvas(W, H)
    g = H - 2
    tops = [14, 12, 10, 9, 8, 7, 7, 6, 6, 5, 5, 4, 4, 4, 3, 3, 3, 3, 4, 4, 5, 5, 4, 4, 3, 3, 3, 3, 3, 4,
            4, 4, 4, 5, 5, 5, 4, 4, 4, 3, 3, 3, 4, 4, 5, 5, 6, 6, 6, 7, 7, 8, 8, 9, 9, 10, 11, 12, 13, 14,
            15, 17, 19, 21]
    for x in range(1, W - 1):                                 # rock outcrop with a grassy brow
        t = tops[x]
        c.draw_vline(x, t, g, 'k')
        for y in range(t + 5, g + 1):
            if hash_xy(x, y) % 13 == 0:
                c.put(x, y, 'x')
            elif hash_xy(x, y) % 17 == 0:
                c.put(x, y, 'K')
        c.draw_vline(x, t, t + 2, 'G')
        c.put(x, t, 'g')
        c.put(x, t + 3, 'l')
        c.put(x, t + 4, 'x')
    for (bx, by, rx, ry) in ((9, 25, 6, 5), (55, 27, 6, 5), (12, 39, 5, 4), (51, 40, 6, 4)):
        for y in range(by - ry, by + ry + 1):                 # boulders: lit upper left, dark lower right
            for x in range(bx - rx, bx + rx + 1):
                e = ((x - bx) / rx) ** 2 + ((y - by) / ry) ** 2
                if e <= 1:
                    edge = e > 0.55
                    if edge and (x - bx) + (y - by) < 0:
                        c.put(x, y, 'K')
                    elif edge:
                        c.put(x, y, 'x')
                    else:
                        c.put(x, y, 'k')
    tx = W // 2 - 11                                          # timbered tunnel
    c.fill_rect(tx, g - 21, tx + 21, g, 'O')
    c.fill_rect(tx + 3, g - 17, tx + 18, g, 'x')
    c.fill_rect(tx + 4, g - 16, tx + 17, g, 'n')
    c.draw_hline(tx + 1, tx + 20, g - 20, 'L')
    c.draw_hline(tx + 1, tx + 20, g - 19, 'w')
    c.draw_hline(tx + 1, tx + 20, g - 18, 'd')
    c.draw_vline(tx + 1, g - 17, g, 'L')
    c.draw_vline(tx + 2, g - 17, g, 'w')
    c.draw_vline(tx + 19, g - 17, g, 'L')
    c.draw_vline(tx + 20, g - 17, g, 'w')
    for y in range(g - 6, g + 1, 2):                          # rails running out
        c.draw_hline(tx + 5, tx + 16, y, 'd')
    c.draw_vline(tx + 7, g - 8, g, 'K')
    c.draw_vline(tx + 14, g - 8, g, 'K')
    c.stamp(tx + 18, g - 15, ['.OO.', 'OYYO', 'OYyO', '.OO.'])  # lantern
    c.stand_prop(tx - 6, SHOVEL)
    c.stand_prop(tx + 24, [                                       # ore cart
        '.O.O.OO.O.',
        'OrOxOrrOxO',
        'OOOOOOOOOO',
        'OKkkkkkkxO',
        'OkkkkkkkxO',
        'OxxxxxxxxO',
        '.OOOOOOOO.',
        '.OxO..OxO.',
        '..O....O..',
    ])
    return Sprite(c, [4, 2])


def draw_fuel_works():
    W, H = 64, 48
    c = Canvas(W, H)
    g = H - 2
    cx, top, rx = 23, 14, 21
    for y in range(top, g + 1):                               # earth-covered charcoal kiln
        t = (y - top) / (g - top)
        half = max(4, min(rx, int(round(rx * min(1.0, (1 - (1 - t) ** 2) ** 0.5 * 1.08)))))
        for x in range(cx - half, cx + half + 1):
            u = (x - cx) / max(1, half)
            ch = 'w'
            if u < -0.55 and t < 0.75:
                ch = 'L'
            if u > 0.55 or t > 0.82:
                ch = 'd'
            if hash_xy(x, y) % 19 == 0 and t > 0.15:
                ch = 'G' if ch != 'd' else 'l'
            c.put(x, y, ch)
    c.stamp_prop(cx - 3, top - 2, ['OOOOOOO', 'OKkkkxO', 'OxxxxxO', 'OOOOOOO'])   # vent
    c.stamp_prop(cx - 1, top - 2 - len(SMOKE), SMOKE)
    for x in (cx - 12, cx - 4, cx + 4, cx + 11):              # air holes at the base, glowing
        c.stamp(x, g - 3, ['OOO', 'OrO' if x in (cx - 4, cx + 11) else 'OxO', 'OOO'])
    c.stand_prop(46, log_pile([3, 2, 1]))
    c.stamp_prop(47, H - 22, [                                      # basket of charcoal on the logs
        '.O.O.O.O.',
        'OxOkOxOxO',
        'OkxxkxxkO',
        'OOOOOOOOO',
        'OLwLwLwdO',
        'OwLwLwLdO',
        '.OOOOOOO.',
    ])
    return Sprite(c, [4, 2])


def draw_workshop():
    b = Building(4, top=9)
    c = b.c
    b.draw_roof('slate', 'shingle')
    b.draw_wall('sand', plinth='stone')
    chx = b.W - 18                                            # chimney with smoke
    c.stamp_prop(chx, b.top + 6, ['OOOOOOOO', 'OKKKKKkO', 'OkkkkkxO', 'OOOOOOOO', '.OKkkxO.', '.OKkkxO.',
                                  '.OkkkxO.', '.OOOOOO.'])
    c.stamp_prop(chx + 1, b.top + 6 - len(SMOKE), SMOKE)
    ox0, ox1 = b.wx0 + 4, b.wx0 + 29                          # open front on a joiner's bench
    g = b.g
    c.fill_rect(ox0, g - DOOR_H + 1, ox1, g, 'O')
    c.fill_rect(ox0 + 1, g - DOOR_H + 2, ox1 - 1, g, 'd')
    c.draw_hline(ox0 + 1, ox1 - 1, g - DOOR_H + 2, 'n')
    c.draw_hline(ox0 + 3, ox0 + 9, g - 13, 'K')                    # tools on the back wall: a saw,
    for x in range(ox0 + 4, ox0 + 10, 2):
        c.put(x, g - 12, 'k')
    c.draw_vline(ox0 + 2, g - 14, g - 12, 'L')
    c.draw_hline(ox0 + 12, ox0 + 14, g - 14, 'x')                  # a mallet and two chisels
    c.draw_vline(ox0 + 13, g - 13, g - 10, 'L')
    for x in (ox0 + 17, ox0 + 19):
        c.draw_vline(x, g - 14, g - 13, 'L')
        c.draw_vline(x, g - 12, g - 10, 'K')
    for x in (ox1 - 4, ox1 - 2):                              # planks leaning in the corner
        c.draw_vline(x, g - 15, g, 'S')
        c.draw_vline(x + 1, g - 15, g, 's')
    c.stand_prop(ox0 + 1, WORKBENCH)
    c.stand_prop(b.wx1 - 16, CRATE)
    c.stamp_prop(b.wx1 - 16, b.H - 19, CRATE)
    c.stand_prop(b.wx1 - 7, POT)
    c.stand_prop(ox1 + 1, JAR)
    return b


# ------------------------------------------------------------------ trades
# The businesses M2's economy needs. Each sign is a board with a pictogram, never a word.
BED = [                 # inn: a bed with a pillow and a plum blanket
    'w........',
    'wWW......',
    'wWWUUUUUw',
    'wUUUUUUUw',
    'wdddddddw',
    'w.......w',
]

LOAF = [                # bakery: a scored loaf
    '...sSSSSs...',
    '.sSSCSSCSSs.',
    'sSSCSSCSSCSs',
    'sSSSSSSSSSSs',
    '.ssssssssss.',
]

ANVIL = [               # smithy: an anvil, horn to the left
    '...KKKKKKKKk',
    'kKKkkkkkkkkx',
    '..xxkkkkkxx.',
    '....xkkkx...',
    '...xkkkkkx..',
    '..xxxxxxxxx.',
]

LANTERN = [
    '.OOO.',
    'OxxxO',
    'OYWYO',
    'OYYyO',
    'OxxxO',
    '.OOO.',
]

BENCH = [
    'OOOOOOOOOOOO',
    'OLLLLLLLLLwO',
    'OwwwwwwwwwdO',
    'OOOOOOOOOOOO',
    '.OdO....OdO.',
    '.OdO....OdO.',
    '.OOO....OOO.',
]

FLOWER_BOX = [          # flowers over a wooden box, on the sill of a 10-px window
    'GPgGWgGYgPGg',
    'OLwwwwwwwwdO',
    'OOOOOOOOOOOO',
]

BREAD_BASKET = [
    '.OSOSOSO.',
    'OSCSSCSsO',
    'OOOOOOOOO',
    'OLwLwLwdO',
    '.OwLwLdO.',
    '..OOOOO..',
]

TROUGH = [              # a water trough on legs, as wide as a stall door
    'OOOOOOOOOOOOOO',
    'OLAAAAAAAAAAwO',
    'OwwwwwwwwwwwdO',
    'OOOOOOOOOOOOOO',
    '.OdO......OdO.',
    '.OdO......OdO.',
]

HORSE_HEAD = [          # looking out over a stall door, muzzle to the left
    '.......OO.O.',
    '......OLwOdO',
    '.....OLLwwdO',
    '....OLLwwwdO',
    '...OLwwnwwdO',
    '..OLwwwwwwdO',
    '.OCwwwwwwddO',
    'OCCCwwwwddO.',
    'OCCOwwwddO..',
    '.OO.OwwdO...',
    '....OwwdO...',
]

HAYLOFT = [             # a loft door open on the hay, under a dormer's roof
    'OOOOOOOOOOOOOOOOOO',
    'OwLOOOOOOOOOOOOwdO',
    'OwLOSCSSCSSSCSOwdO',
    'OwLOSSCSSsSSSSOwdO',
    'OwLOOOOOOOOOOOOwdO',
    'OOOOOOOOOOOOOOOOOO',
]

ANVIL_ON_STUMP = [
    'OOOOOOOOOOO.',
    'OKKKKKKKKkxO',
    '.OOkkkkkxOO.',
    '..OOkkxOO...',
    '.OLwwwwdO...',
    '.OLwwwwdO...',
    '.OwwwwwdO...',
    '.OOOOOOOO...',
]

HEARTH = [              # a brick forge, coals glowing on top
    'OOOOOOOOOOOO',
    'OrRYWWYRrRrO',
    'OOOOOOOOOOOO',
    'ORRrRRRrRRrO',
    'OrrrrrrrrrrO',
    'ORrRRRrRRRrO',
    'OrrrrrrrrrrO',
    'ORRRrRRRrRrO',
    'OOOOOOOOOOOO',
]

TUB = BARREL[:1] + ['OAAAAAAO'] + BARREL[2:]    # a barrel brimming with water


def sign_board(pict):
    """A small wooden board with a cream face and the pictogram on it."""
    w, h = len(pict[0]) + 4, len(pict) + 4
    rows = ['O' * w, 'O' + 'L' * (w - 3) + 'wO']
    rows += ['OL' + 'C' * (w - 4) + 'dO'] * (h - 4)
    rows += ['O' + 'w' * (w - 3) + 'dO', 'O' * w]
    rows = [list(r) for r in rows]
    for y, row in enumerate(pict):
        for x, ch in enumerate(row):
            if ch != '.':
                rows[2 + y][2 + x] = ch
    return [''.join(r) for r in rows]


def draw_hanging_sign(c, x, y, pict):
    """A sign board hung on two short chains from a wooden bracket fixed to the wall at its left end."""
    board = sign_board(pict)
    bw = len(board[0])
    c.stamp_prop(x, y, ['O' * (bw + 1), 'O' + 'L' * (bw - 1) + 'O', 'O' + 'w' * (bw - 2) + 'dO', 'O' * (bw + 1)])
    for cx in (x + 3, x + bw - 3):
        c.put(cx, y + 4, 'x')
    c.stamp_prop(x + 1, y + 5, board)


def stack(c, x, y, h, smoke=False):
    """A stone chimney: a lit cap over h rows of stack; snow settles on the cap."""
    c.stamp_prop(x, y, ['OOOOOOOO', 'OKKKKKkO', 'OkkkkkxO', 'OOOOOOOO'] + ['.OKkkxO.'] * h)
    if _snowing:
        c.draw_hline(x + 1, x + 6, y + 1, 'W')
        c.draw_hline(x + 1, x + 6, y + 2, 'I')
    if smoke:
        c.stamp_prop(x + 1, y - len(SMOKE), SMOKE)


def build_stall_door():
    """A stable's half door: a braced lower leaf under the open upper leaf and the dark stall."""
    rows = ['O' * 14] + ['O' + 'n' * 12 + 'O'] * 6
    rows += ['O' * 14, 'OLLLLLLLLLLLwO'] + ['OLwwwwwwwwwwdO'] * 4
    rows = [list(r) for r in rows]
    for i in range(4):
        rows[9 + i][3 + 2 * i] = 'd'
        rows[9 + i][4 + 2 * i] = 'd'
    return [''.join(r) for r in rows]


def draw_gablet(c, x, y, w, front, ramp):
    """A small gabled dormer on a roof face: its roof in the roof's ramp, or snow, with `front`
    stamped under it. (x, y) is the top left of its roof."""
    H, B, D = ('W', 'W', 'I') if _snowing else (RAMPS[ramp]['H'], RAMPS[ramp]['B'], RAMPS[ramp]['D'])
    half = w // 2
    for i in range(half):
        y0 = y + half - 1 - i
        c.put(x + i, y0, 'O')
        c.put(x + w - 1 - i, y0, 'O')
        for yy in range(y0 + 1, y + half + 1):
            c.put(x + i, yy, H if i < half // 2 else B)
            c.put(x + w - 1 - i, yy, D)
    c.draw_hline(x, x + w - 1, y + half, D)
    c.stamp_prop(x + 1, y + half + 1, front)


def draw_inn():
    b = Building(5, roof_rows=20, top=6, wall_rows=37, door=True)
    c = b.c
    W, E, g = b.W, b.E, b.g
    jetty = E + 15
    ux0, ux1 = b.wx0 - 1, b.wx1 + 1                          # the upper storey overhangs a pixel
    draw_hip_roof(c, 1, W - 2, b.top + 1, E - 1, 'terracotta', 'tile')
    c.draw_hline(ux0, ux1, E, 'O')
    draw_wall(c, ux0, ux1, E + 1, jetty - 1, 'cream', plinth=None)
    c.draw_hline(ux0, ux1, E + 1, 'd')
    for px in (ux0, 21, 39, 57, ux1 - 1):                     # half-timbered: posts between the windows
        c.draw_vline(px, E + 1, jetty - 1, 'w')
        c.draw_vline(px + 1, E + 1, jetty - 1, 'd')
    for x in (8, 26, 44, 62):
        b.add_window(x, 'C', y=E + 2, sill=None)
        c.stamp_prop(x - 1, E + 11, FLOWER_BOX)
    for row, ch in enumerate('wdO'):
        c.draw_hline(ux0, ux1, jetty + row, ch)
    draw_wall(c, b.wx0, b.wx1, jetty + 3, g, 'sand')
    b.add_doorway()
    b.add_window(6, 'w', y=jetty + 6)
    b.add_window(W - 15, 'w', y=jetty + 6)
    c.stand_prop(5, BENCH)
    c.stamp_prop(b.get_door_x() - 7, jetty + 5, LANTERN)
    c.stand_prop(b.get_door_x() + 20, BARREL)
    draw_hanging_sign(c, b.get_door_x() + 18, jetty + 3, BED)
    stack(c, 12, 0, 5)
    stack(c, W - 20, 0, 5)
    return b


def draw_bakery():
    b = Building(4, top=10, door=True)
    c = b.c
    W, E = b.W, b.E
    b.draw_roof('shingle', 'shingle')
    b.draw_wall('cream')
    stack(c, W - 21, b.top - 1, 5, smoke=True)
    b.add_doorway()
    x0 = b.wx0 + 2                                            # loaves on show under an awning
    c.stamp(x0, E + 7, build_window('w', w=16, h=11))
    c.draw_hline(x0, x0 + 15, E + 18, 'w')
    c.swap(x0, E + 19, x0 + 15, E + 19, SHADE)
    for i, x in enumerate(range(x0 + 2, x0 + 14, 4)):
        c.fill_rect(x, E + 9, x + 2, E + 10, 'S')
        c.put(x + 2, E + 10, 's')
        c.fill_rect(x, E + 14, x + 2, E + 15, 'S' if i % 2 else 's')
    c.stamp_prop(b.wx0, E, build_awning(20, 'R', 'r', 'C', 'c', h=6))
    c.stamp_prop(W // 2 - 8, E - 11, sign_board(LOAF))
    b.add_window(b.wx1 - 13, 'w', sill='w')
    c.stand_prop(b.wx1 - 9, SACK)
    c.stand_prop(b.get_door_x() + 20, BREAD_BASKET)
    return b


def draw_smithy():
    b = Building(4, top=9, door=True)
    c = b.c
    W, E, g = b.W, b.E, b.g
    b.draw_roof('slate', 'slate')
    b.draw_wall('stone', 'stone', plinth=None)
    stack(c, 7, b.top - 2, 8, smoke=True)
    ox0, ox1 = 19, 46                                         # open front on the forge
    c.fill_rect(ox0, g - DOOR_H + 1, ox1, g, 'O')
    c.fill_rect(ox0 + 1, g - DOOR_H + 2, ox1 - 1, g, 'd')
    c.draw_hline(ox0 + 1, ox1 - 1, g - DOOR_H + 2, 'n')
    hx = ox0 + 2
    for x, y in ((hx + 1, g - 12), (hx + 10, g - 12), (hx + 2, g - 10), (hx + 9, g - 10)):
        c.put(x, y, 'r')                                      # glow on the back wall
    c.stamp_prop(hx + 1, g - 16, ['.OOOOOOOO.', 'OKKKKKKKkO', 'OkkkkkkkxO', '.OOOOOOOO.'])   # hood
    c.draw_vline(hx + 5, g - 12, g - 10, 'x')
    c.stamp_prop(hx, g - 9, HEARTH)
    c.stamp_prop(hx + 11, g - 9, ['OOOO..', 'OLwdO.', 'OwwddO', 'OwwddO', '.OdO..', '..O...'])   # bellows
    for x in (ox1 - 6, ox1 - 3):                              # tongs and hammers on the back wall
        c.draw_vline(x, g - 14, g - 8, 'x')
        c.put(x - 1, g - 14, 'k')
    c.stamp_prop(W // 2 - 8, E - 11, sign_board(ANVIL))
    c.stand_prop(ox1 + 2, ANVIL_ON_STUMP)
    c.stand_prop(b.wx0 + 3, TUB)
    for x in (b.wx0 + 4, b.wx0 + 10):                         # shoes hung on the wall
        c.stamp(x, E + 5, ['OOOO', 'OkOk', 'OxOx', '.OO.'])
    return b


def draw_stable():
    b = Building(5, top=6, door=True)
    c = b.c
    W, E, g = b.W, b.E, b.g
    b.draw_roof('thatch', 'thatch')
    b.draw_wall('wood', 'vboard', plinth=None)
    draw_big_doors(c, W // 2 - 13, g, 26)
    c.stamp(W // 2 - 2, E + 1, ['xk.kx', 'xk.kx', '.xkx.'])   # a shoe nailed over the doors is the sign
    for x in (b.wx0 + 5, b.wx1 - 18):
        c.stamp(x, g - 12, build_stall_door())
    c.stamp_prop(b.wx0 + 4, g - 17, HORSE_HEAD)
    draw_gablet(c, W // 2 - 10, b.top + 1, 20, HAYLOFT, 'thatch')
    c.stamp_prop(b.wx0 + 5, g - 5, TROUGH)                          # its top rail is the stall door's
    c.stand_prop(b.wx1 - 10, HAY)
    return b


# ------------------------------------------------------------------ farm buildings
VENT = ['OOOO', 'OnnO', 'OnnO', 'OnnO', 'OnnO', 'OOOO']

LOFT = ['OOOOOOOOO', 'OdddddddO', 'OdSSCSSdO', 'OSSCSSSsO', 'OOOOOOOOO']     # a loft opening on the hay

STADDLE = [             # a staddle stone: a cap on a post, so damp and mice stay out of the store
    'OOOOOOOO',
    'OKKKKKkO',
    'OkkkkkxO',
    '.OOkxOO.',
    '..OKxO..',
    '..OKxO..',
    '.OOkxOO.',
    '.OOOOOO.',
]

SMALL_DOOR = ['OOOOOOOO', 'OddddddO', 'OdLwwwdO', 'OdLwwwdO', 'OdLwYwdO', 'OdLwwwdO', 'OdLwwwdO', 'OddddddO',
              'OOOOOOOO']

LOFT_DOOR = ['OOOOOOOOOO', 'OddddddddO', 'OdLwwwwddO', 'OdLwwwwddO', 'OdLwwwwddO', 'OdLwwwwddO',
             'OdLwwwwddO', 'OddddddddO', 'OOOOOOOOOO']

HOIST = ['OOOOOOOO', 'OLLLLLwO', 'OwwwwwdO', 'OOOOOOOO']

LOFT_CRATES = [         # a loft door open on stacked crates
    'OOOOOOOOOOOOOOOOOO',
    'OwLOOOOOOOOOOOOwdO',
    'OwLOdLwwdLwwdLOwdO',
    'OwLOLwwdLwwdLwOwdO',
    'OwLOOOOOOOOOOOOwdO',
    'OOOOOOOOOOOOOOOOOO',
]

FLUME = [               # a plank channel bringing water onto the wheel's top
    'OOOOOOOOOOOOOOOOOOOO',
    'OLLLLLLLLLLLLLLLLLwO',
    'OAAAAAAAAAAAAAAAAAWO',
    'OwwwwwwwwwwwwwwwwwdO',
    'OOOOOOOOOOOOOOOOOOOO',
]


def draw_tall_doors(c, x0, y_ground, w, h):
    """Wagon doors h rows tall: two planked leaves with X braces and a middle rail."""
    top = y_ground - h + 1
    c.fill_rect(x0, top, x0 + w - 1, y_ground, 'O')
    c.fill_rect(x0 + 1, top + 1, x0 + w - 2, y_ground, 'w')
    mid = x0 + w // 2
    c.draw_vline(mid, top + 1, y_ground, 'O')
    for a, b in ((x0 + 1, mid - 1), (mid + 1, x0 + w - 2)):
        c.draw_hline(a, b, top + 1, 'd')
        c.draw_vline(a, top + 2, y_ground, 'L')
        for x in range(a + 3, b, 4):
            c.draw_vline(x, top + 2, y_ground, 'd')
        c.draw_hline(a, b, y_ground - h // 2, 'd')
        span = b - a
        for i in range(h - 3):
            t = i / (h - 4)
            c.put(a + round(t * span), top + 2 + i, 'L')
            c.put(b - round(t * span), top + 2 + i, 'L')


def draw_barn():
    """A stone threshing barn under thatch, with a timber wagon porch in the middle."""
    b = Building(5, top=8, door=True)
    c = b.c
    W, E, g = b.W, b.E, b.g
    b.draw_roof('thatch', 'thatch')
    b.draw_wall('stone', 'stone', plinth=None)
    px0, px1 = W // 2 - 16, W // 2 + 15
    xm, trim_row = draw_gable_roof(c, px0, px1, E + 2, 12, 4, 'thatch', trim='L')
    for x in range(px0 + 2, px1 - 1):
        c.draw_vline(x, trim_row(x) + 1, g, 'w' if (x - px0) % 4 else 'd')
        c.put(x, trim_row(x) + 1, 'd')
    c.draw_vline(px0 + 1, trim_row(px0 + 1) + 1, g, 'L')
    c.draw_vline(px1 - 1, trim_row(px1 - 1) + 1, g, 'd')
    c.stamp(xm - 4, E - 6, LOFT)
    draw_tall_doors(c, px0 + 3, g, px1 - px0 - 5, 22)
    for x in (b.wx0 + 7, b.wx1 - 10):                         # slit vents in the stone
        c.stamp(x, E + 4, VENT)
        c.draw_hline(x, x + 3, E + 10, 'K')
    c.stand_prop(b.wx0 + 2, HAY)
    c.stamp_prop(b.wx0 + 6, b.H - 15, HAY)
    c.stand_prop(b.wx1 - 11, SACK)
    return b


def draw_granary():
    """A small timber store on staddle stones, its door above the reach of mice."""
    W, H = 32, 48
    c = Canvas(W, H)
    g = H - 2
    E, floor = 19, g - 8
    draw_hip_roof(c, 1, W - 2, 1, E - 1, 'thatch', 'thatch')
    c.draw_hline(3, W - 4, E, 'O')
    draw_wall(c, 3, W - 4, E + 1, floor - 2, 'wood', 'vboard', plinth=None)
    for row, ch in enumerate('OLdO'):                         # the floor beam
        c.draw_hline(2, W - 3, floor - 1 + row, ch)
    for x in (2, W // 2 - 4, W - 10):
        c.stamp_prop(x, floor + 2, STADDLE)
    c.stamp(W // 2 - 4, E + 2, SMALL_DOOR)
    return Sprite(c, [2, 2], door=[W // 2, g])


def draw_shed():
    """A small tool shed with a water butt and a stack of logs."""
    W, H = 32, 32
    c = Canvas(W, H)
    g = H - 2
    E = 12
    draw_hip_roof(c, 1, W - 2, 1, E - 1, 'shingle', 'shingle')
    c.draw_hline(3, W - 4, E, 'O')
    draw_wall(c, 3, W - 4, E + 1, g, 'wood', 'vboard', plinth=None)
    door = [list('OOOOOOOOOO')] + [list('OLwwwwwwdO') for _ in range(14)]
    for i in range(6):                                        # a Z brace and a latch
        door[2 + i][2 + i] = 'd'
    door[10][6] = 'Y'
    c.stamp(W // 2 - 7, g - 14, [''.join(r) for r in door])
    c.stamp(W - 11, E + 3, ['OOOOOO', 'OAAWAO', 'OaaaaO', 'OOOOOO'])
    c.stand_prop(2, TUB)
    c.stand_prop(W - 12, log_pile([2, 1]))
    return Sprite(c, [2, 1], door=[W // 2 - 2, g])


def build_paddle_wheel(r):
    """A paddle wheel of radius r seen face on: lit rim, eight spokes, twelve paddles and a hub."""
    size = 2 * r + 3
    c0 = size / 2
    rows = [['.'] * size for _ in range(size)]
    for y in range(size):
        for x in range(size):
            dx, dy = x + 0.5 - c0, y + 0.5 - c0
            d = math.hypot(dx, dy)
            ang = math.degrees(math.atan2(dy, dx)) % 360
            if d <= 2.2:
                rows[y][x] = 'L' if dx + dy < 0 else 'd'
            elif r - 2.6 <= d <= r - 1.2:
                rows[y][x] = 'L' if dy < -abs(dx) * 0.3 else 'w'
            elif d < r - 2.6 and min(ang % 45, 45 - ang % 45) * math.pi / 180 * d < 0.8:
                rows[y][x] = 'w'
            elif r - 1.2 < d <= r + 1.4 and min(ang % 30, 30 - ang % 30) * math.pi / 180 * d < 1.4:
                rows[y][x] = 'd' if dy > 0 else 'w'
    return [''.join(r) for r in rows]


def draw_watermill():
    """A mill house on the bank with its overshot wheel on the river to the right (east). The
    footprint is the house alone; the wheel, flume and foam stand on the water tiles beside it, the
    foam unringed so it merges with the river."""
    W, H = 92, 60
    c = Canvas(W, H)
    top, bw = 2, 64
    E, g = top + 1 + ROOF, H - 2
    draw_hip_roof(c, 1, bw - 2, top + 1, E - 1, 'slate', 'slate')
    c.draw_hline(3, bw - 4, E, 'O')
    draw_wall(c, 3, bw - 4, E + 1, E + 12, 'wood', 'vboard', plinth=None)
    draw_wall(c, 3, bw - 4, E + 13, g, 'stone', 'stone', plinth=None)
    c.draw_hline(3, bw - 4, E + 13, 'K')
    dx = (bw - 18) // 2
    c.stamp(dx, g - DOOR_H + 1, build_doorway())
    for x in (7, bw - 17):
        c.stamp(x, E + 2, build_window('w'))
    c.stamp(dx + 4, E + 2, LOFT_DOOR)                         # sack loft with its hoist
    c.stamp_prop(dx + 6, E - 3, HOIST)
    c.draw_vline(dx + 10, E + 1, E + 3, 'S')
    c.stamp_prop(dx + 7, E + 4, SACK)
    c.stand_prop(5, SACK)
    c.stand_prop(11, SACK)
    r, cx = 15, bw + 9
    wy = g - 2 * r - 2
    c.stamp_prop(cx - r - 1, wy, build_paddle_wheel(r))
    fy = wy - 3
    c.stamp_prop(bw - 9, fy, FLUME)
    spill = []                                                # water falling behind the paddles, foam below
    for y in range(fy + 3, H):
        row = ['.'] * W
        falling = y < g - 3
        for x in (range(cx + 1, cx + 5) if falling else range(cx - r - 3, cx + r + 3)):
            row[x] = ('W' if (x + y) % 3 == 0 else 'A') if falling else ('W' if (x * 3 + y) % 4 else 'A')
        spill.append(''.join(row))
    c.under.append((0, fy + 3, spill))
    return Sprite(c, [4, 2], anchor=(bw // 2, H - 1), door=[bw // 2, g])


# ------------------------------------------------------------------ library parts
# The library landmark (landmarks.py) and the large civic library share these, so both read as
# one building type: a sandstone reading hall, tall arched windows, an open-book plaque and a
# fanlit arched entrance.
BOOK = [                # an open book on a framed stone plaque
    '.OOOOOOOOOOOOOOOOO.',
    'OKKKKKKKKKKKKKKKKkO',
    'OKk..OOO...OOO..kxO',
    'OKkOOWWWOOOCCCOOkxO',
    'OKOWWWWWWOCCCCCcOxO',
    'OKOWxxxxWOCxxxxcOxO',
    'OKOWWWWWWOCCCCCcOxO',
    'OKOWxxxWWOCCxxxcOxO',
    'OKOWWWWWWOCCCCCcOxO',
    'OKkOOOOOWOCOOOOOkxO',
    'OKkxxxxxOOOxxxxxkxO',
    'OkxxxxxxxxxxxxxxxxO',
    '.OOOOOOOOOOOOOOOOO.',
]

SHRUB = [               # a clipped shrub in a stone planter
    '..OOOOO..',
    '.OgggGGO.',
    'OggGGGGGO',
    'OgGGGGlGO',
    'OGGGGlllO',
    '.OllllO..',
    'OKKKKKKkO',
    'OkkkkkkxO',
    'OkkkkkkxO',
    'OOOOOOOOO',
]


def build_arched_window(w, h, frame='C'):
    """A tall window under a round head: a fanlit head, then two lights in four panes."""
    f = frame
    left = (w - 3) // 2
    right = w - 3 - left - 2
    rows = ['..' + 'O' * (w - 4) + '..', '.O' + f * (w - 4) + 'O.']
    rows += ['O' + f + 'A' * (w - 4) + f + 'O'] * 3
    rows.append('O' + f * (w - 2) + 'O')
    body = h - 8
    for i in range(body):
        g = 'A' if i < body // 2 else 'a'
        rows.append('O' + f * (w - 2) + 'O' if i in (body // 3, 2 * body // 3) else
                    'O' + f + g * left + f + g * right + f + 'O')
    rows.append('O' + f * (w - 2) + 'O')
    rows.append('O' * w)
    rows = [list(r) for r in rows]
    rows[2][2] = rows[3][2] = rows[6][2] = 'W'
    return [''.join(r) for r in rows]


def draw_reading_hall(c, x0, x1, E, base):
    """Sandstone walls under a frieze, on a rusticated stone plinth that ends on row `base`."""
    draw_wall(c, x0, x1, E + 1, base, 'sand', plinth=None)
    for y, ch in ((E + 1, 's'), (E + 2, 'C'), (E + 3, 'C'), (E + 4, 's')):
        c.draw_hline(x0, x1, y, ch)
    c.fill_rect(x0, base - 5, x1, base, 'k')
    c.fill_pattern(x0, base - 5, x1, base, ['Kkkkkkkkkkkx', 'kkkkkkkkkkkx', 'xxxxxxxxxxxx'], stagger=6)
    c.draw_hline(x0, x1, base - 6, 'K')
    c.draw_vline(x0, base - 5, base, 'K')
    c.draw_vline(x1, base - 5, base, 'x')


def draw_entrance_bay(c, x0, x1, top, bottom):
    """A cream ashlar bay rising above the eave, with a lit cornice and outlined sides."""
    c.fill_rect(x0, top, x1, bottom, 'C')
    c.fill_pattern(x0, top + 3, x1, bottom, ['CCCCCCCCCCCCCC', 'CCCCCCCCCCCCCC', 'CCCCCCCCCCCCCC',
                                      'cccccccccccccC'], stagger=7, oy=1)
    for y, ch in ((top, 'W'), (top + 1, 'C'), (top + 2, 'c'), (top + 3, 'O')):
        c.draw_hline(x0 - 1, x1 + 1, y, ch)
    c.draw_vline(x0 - 1, top + 4, bottom, 'O')
    c.draw_vline(x1 + 1, top + 4, bottom, 'O')
    c.draw_vline(x0, top + 4, bottom, 'W')
    c.draw_vline(x1, top + 4, bottom, 'c')


def draw_fanlight_arch(c, ax, r, spring, base):
    """Double doors under a round arch of radius r with a fanlight, a lit surround and a keystone;
    the arch springs at row `spring` and the doors stand on row `base`."""
    for y in range(spring - r - 2, base + 1):
        for x in range(ax - r - 2, ax + r + 2):
            d = math.hypot(x + 0.5 - ax, min(0.0, y + 0.5 - spring))
            if y >= spring:
                d = abs(x + 0.5 - ax)
            if d < r - 1:
                ang = math.degrees(math.atan2(spring - y, x + 0.5 - ax))
                fan = y < spring and abs(ang % 45) < 8
                c.put(x, y, 'C' if fan else 'A' if y < spring - 3 else 'a')
            elif d < r:
                c.put(x, y, 'O')
            elif d < r + 2 and y < spring:
                c.put(x, y, 'W' if x < ax else 'c')
    c.fill_rect(ax - 1, spring - r - 2, ax, spring - r - 1, 'W')
    c.draw_hline(ax - r + 1, ax + r - 2, spring, 'C')
    c.stamp(ax - 9, spring + 1, build_double_door(h=base - spring))


# ------------------------------------------------------------------ large civic buildings
# For capitals and cities, where a town's hall would be lost among hundreds of houses. Each is
# today's building at a larger size, in the same materials, roof and pictogram: more bays, an
# upper storey and a bigger footprint, never richer trim. Towns keep the standard set.
CLOCK_FACE = [
    '...OOOOOOO...',
    '..OWWCCCCCO..',
    '.OWCCCCdCCcO.',
    'OWCCCCCdCCCcO',
    'OWCCCCCdCCCcO',
    'OCCCCCCdCCCcO',
    'OCCCCCCddddcO',
    'OCCCCCCCCCCcO',
    'OCCCCCCCCCCcO',
    '.OCCCCCCCCcO.',
    '..OcccccccO..',
    '...OOOOOOO...',
]

SCALES_LARGE = [
    '.......xx.......',
    '.xxxxxxxxxxxxxx.',
    '.x.....xx.....x.',
    'x.x....xx....x.x',
    'x.x....xx....x.x',
    'xxx....xx....xxx',
    '.......xx.......',
    '.......xx.......',
    '....xxxxxxxx....',
]

ROUND_WINDOW = ['.OOOOO.', 'OWAAAcO', 'OAAWAcO', 'OAaaacO', '.OOOOO.']

SQUARE_WINDOW = ['OOOOOOO', 'OCCCCCO', 'OCAAACO', 'OCAWACO', 'OCaaaCO', 'OCCCCCO', 'OOOOOOO']


def draw_quoins(c, x, y0, y1, right=False):
    """Dressed corner stones up a wall corner: long and short cream blocks, each over a shaded course."""
    face, edge = ('c', 's') if right else ('C', 'c')
    for i, y in enumerate(range(y0, y1 - 1, 3)):
        w = 4 if i % 2 == 0 else 2
        a = x - w + 1 if right else x
        c.draw_hline(a, a + w - 1, y, face)
        c.draw_hline(a, a + w - 1, y + 1, face)
        c.draw_hline(a, a + w - 1, y + 2, edge)


def draw_front_steps(c, x0, x1, g, n):
    """n steps before a door, each wider than the one above it."""
    for i in range(n):
        y = g - 2 * (n - 1 - i) - 1
        a, z = x0 - 3 * i, x1 + 3 * i
        c.draw_hline(a, z, y, 'C')
        c.draw_hline(a, z, y + 1, 'c')
        c.put(z, y + 1, 'K')


def draw_clock_tower(c, cx, top, bottom, half=13):
    """A sandstone clock tower on the facade's centre line: a slate pyramid, a cornice, the clock
    and a slit window, standing down to row `bottom`."""
    x0, x1 = cx - half, cx + half - 1
    for i in range(12):
        y = top + i
        a, z = cx - 1 - i - (i > 0), cx + i + (i > 0)
        c.draw_hline(a, z, y, 'x' if i == 11 else 'k')
        c.put(a, y, 'K')
        c.put(a + 1, y, 'K')
        c.put(z, y, 'x')
    if _snowing:
        c.swap(cx - 14, top, cx + 13, top + 10, SNOW_DECK)
    y = top + 12
    for row, ch in enumerate('OCsO'):
        c.draw_hline(x0 - 1, x1 + 1, y + row, ch)
    y += 4
    c.fill_rect(x0, y, x1, bottom, 'S')
    c.draw_vline(x0 - 1, y, bottom, 'O')
    c.draw_vline(x1 + 1, y, bottom, 'O')
    c.draw_vline(x0, y, bottom, 'C')
    c.draw_vline(x1, y, bottom, 's')
    c.draw_hline(x0, x1, y, 's')
    c.stamp(cx - 6, y + 3, CLOCK_FACE)
    c.draw_hline(x0, x1, y + 17, 'C')
    c.draw_hline(x0, x1, y + 18, 's')
    c.stamp(cx - 3, y + 21, ['OOOOOO', 'OddddO', 'OwwwwO', 'OddddO', 'OwwwwO', 'OddddO', 'OOOOOO'])
    c.draw_hline(x0, x1, bottom - 1, 'C')
    c.draw_hline(x0, x1, bottom, 's')


def build_class_window(n, frame='w'):
    """A classroom window: n tall lights side by side, with a transom across them."""
    rail = 'O' + (frame * 5 + 'O') * n
    rows = ['O' * (6 * n + 1), rail]
    rows += ['O' + (frame + 'AAAA' + 'O') * n] * 5 + [rail] + ['O' + (frame + 'aaaa' + 'O') * n] * 4
    rows += [rail, 'O' * (6 * n + 1)]
    rows = [list(r) for r in rows]
    for k in range(n):
        rows[2][2 + 6 * k] = rows[3][2 + 6 * k] = 'W'
    return [''.join(r) for r in rows]


def draw_porch_roof(c, x, y):
    """A little gabled terracotta roof over a porch, under snow in winter."""
    R, r, S = ('W', 'I', 'W') if _snowing else ('R', 'r', 'S')
    c.stamp_prop(x, y, ['......OOOOOOOOOOOO......', '....OO' + R * 11 + r * 2 + 'OO....',
                        '..OO' + R * 15 + r * 3 + 'OO..', 'OO' + S * 21 + 's' + 'OO',
                        'O' + 'r' * 22 + 'O', 'O' * 24])


def draw_hood(c, x, y, w, ramp):
    """A narrow roof or canopy over a door, seen from above, its lowest row the eave; snow lies on
    it in winter."""
    rp = RAMPS['snow' if _snowing else ramp]
    c.stamp_prop(x, y, ['O' * w, 'O' + rp['H'] * (w - 2) + 'O', 'O' + rp['B'] * (w - 3) + rp['D'] + 'O',
                        'O' + RAMPS[ramp]['D'] * (w - 2) + 'O', 'O' * w])


def draw_posts(c, xs, y, g):
    """Slim white posts from row y down to the ground row."""
    for x in xs:
        c.stamp_prop(x, y, ['OWcO'] * (g - y + 1))


def draw_large_town_hall():
    b = Building(8, roof_rows=26, top=24, depth=3, wall_rows=STOREYS, door=True)
    c = b.c
    W, E, g = b.W, b.E, b.g
    b.draw_roof('terracotta', 'tile')
    for x0, x1 in ((1, 32), (W - 33, W - 2)):                 # end pavilions under taller roofs
        draw_hip_roof(c, x0, x1, b.top - 5, E - 1, 'terracotta', 'tile')
    c.draw_hline(b.wx0, b.wx1, E, 'O')
    up, ground = b.draw_storeys('sand')
    c.draw_vline(31, up, g - 3, 's')                               # the pavilions stand forward of the wings
    c.draw_vline(W - 32, up, g - 3, 'C')
    for x in (b.wx0, 30, W - 31, b.wx1):
        draw_quoins(c, x, up, g - 3, right=x in (30, b.wx1))
    draw_clock_tower(c, W // 2, 1, E - 1)
    for x in (6, 18, 37, W - 47, W - 28, W - 16):
        b.add_window(x, 'C', y=up + 2, sill='C')
        b.add_window(x, 'C', y=ground + 2, sill='C')
    b.add_window(W // 2 - 5, 'C', y=up + 2, sill='C')
    dx = b.get_door_x()
    c.fill_rect(dx - 2, g - DOOR_H - 1, dx + 19, g, 'K')           # stone surround on the entrance
    c.draw_vline(dx + 19, g - DOOR_H, g, 'k')
    c.draw_vline(dx + 18, g - DOOR_H + 1, g, 'k')
    b.add_doorway()
    draw_front_steps(c, dx - 3, dx + 20, g, 2)
    return b


def draw_large_courthouse():
    b = Building(7, roof_rows=26, top=4, depth=3, wall_rows=STOREYS, door=True)
    c = b.c
    W, E, g = b.W, b.E, b.g
    b.draw_roof('slate', 'slate')
    up, ground = b.draw_storeys('cream', plinth=None)
    px0, px1 = 20, W - 21
    c.fill_rect(px0 + 2, E + 1, px1 - 2, g - 3, 'c')               # wall in the portico's shade
    c.draw_hline(px0 + 2, px1 - 2, E + 3, 'S')
    c.stamp(W // 2 - 9, g - 3 - DOOR_H + 1, build_doorway())        # doorway on the top step
    for x in (34, W - 39):                                    # narrow windows between the columns
        c.stamp(x, E + 8, NARROW_WINDOW)
        c.stamp(x, ground + 2, NARROW_WINDOW[:9] + ['OOOOO'])
    for x in (6, W - 16):                                     # the wings
        b.add_window(x, 'C', y=up + 2, sill='C')
        b.add_window(x, 'C', y=ground + 2, sill='C')
    draw_portico(c, px0, px1, E, g, (24, 41, W - 47, W - 30), SCALES_LARGE, 17)
    return b


def draw_large_library():
    """The library landmark's reading hall, a bay wider each side and a tile deeper, with a
    gallery storey of square windows over its tall arched ones."""
    W, H = 112, 86
    c = Canvas(W, H)
    E, g = 26, H - 2
    base = g - 7                                              # the wall's foot, over the steps
    draw_hip_roof(c, 1, W - 2, 1, E - 1, 'slate', 'slate')
    c.draw_hline(3, W - 4, E, 'O')
    draw_reading_hall(c, 3, W - 4, E, base)
    gallery = E + 6
    for px in (4, 16, 28, 40, W - 43, W - 31, W - 19, W - 7):    # cream piers between the bays
        c.draw_vline(px, E + 5, base - 7, 'W' if px < W // 2 else 'C')
        c.draw_vline(px + 1, E + 5, base - 7, 'C')
        c.draw_vline(px + 2, E + 5, base - 7, 's')
    c.draw_hline(3, W - 4, gallery + 9, 'C')                       # string course under the gallery
    c.swap(3, gallery + 10, W - 4, gallery + 10, SHADE)
    for x in (8, 20, 32, W - 39, W - 27, W - 15):
        c.stamp(x, gallery + 1, SQUARE_WINDOW)
        c.stamp(x - 1, gallery + 12, build_arched_window(9, 26))
        c.put(x + 3, gallery + 11, 'W')                       # keystone
        c.draw_hline(x - 1, x + 7, gallery + 38, 'C')
    draw_entrance_bay(c, W // 2 - 15, W // 2 + 14, 6, base - 6)
    c.stamp_prop(W // 2 - 9, 11, BOOK)
    draw_fanlight_arch(c, W // 2, 10, base - 19, base)
    for i in range(3):                                        # steps, widening toward the street
        y = base + 1 + 2 * i
        x0, x1 = 30 - 3 * i, W - 31 + 3 * i
        c.draw_hline(x0, x1, y, 'C')
        c.draw_hline(x0, x1, y + 1, 'c')
        c.put(x1, y + 1, 'K')
    c.stand_prop(10, SHRUB)
    c.stand_prop(W - 19, SHRUB)
    return Sprite(c, [7, 3], door=[W // 2, g])


def draw_large_school():
    b = Building(6, roof_rows=26, top=16, depth=3, wall_rows=STOREYS, door=True)
    c = b.c
    W, E, g = b.W, b.E, b.g
    b.draw_roof('terracotta', 'tile')
    up, ground = b.draw_storeys('cream', 'clapboard', band=('W', 'C'))
    c.stamp_prop(W // 2 - 7, b.top + 4 - len(CUPOLA) + 1, CUPOLA)
    gx0, gx1 = W // 2 - 16, W // 2 + 15                      # the schoolhouse gable over the entrance
    xm, trim_row = draw_gable_roof(c, gx0, gx1, E + 1, 10, 4, 'terracotta', trim='W')
    for x in range(gx0 + 2, gx1 - 1):
        c.draw_vline(x, trim_row(x) + 1, E + 1, 'C' if (trim_row(x) + x) % 3 else 'c')
    c.stamp(xm - 3, E - 6, ROUND_WINDOW)
    for x in (6, W - 25):                                     # classrooms either side
        c.stamp(x, up + 1, build_class_window(3))
        c.draw_hline(x, x + 18, up + 15, 'L')
        c.stamp(x, ground + 2, build_class_window(3))
        c.draw_hline(x, x + 18, ground + 15, 'L')
    b.add_window(W // 2 - 5, 'w', y=up + 2, sill='L')
    dx = b.get_door_x()
    b.add_doorway()
    draw_porch_roof(c, dx - 3, ground - 3)
    draw_posts(c, (dx - 3, dx + 17), ground + 3, g)
    return b


def draw_large_clinic():
    b = Building(6, roof_rows=26, top=4, depth=3, wall_rows=STOREYS, door=True)
    c = b.c
    W, E, g = b.W, b.E, b.g
    b.draw_roof('green', 'shingle')
    for x0, x1 in ((1, 28), (W - 29, W - 2)):                 # wards either side under taller roofs
        draw_hip_roof(c, x0, x1, b.top - 3, E - 1, 'green', 'shingle')
    c.draw_hline(b.wx0, b.wx1, E, 'O')
    up, ground = b.draw_storeys('cream')
    c.draw_vline(27, up, g - 3, 'c')
    c.draw_vline(W - 28, up, g - 3, 'W')
    for x in (6, 16, W - 26, W - 16):
        b.add_window(x, 'W', y=up + 2, w=9)
        b.add_window(x, 'W', y=ground + 2, w=9)
    for x in (31, 43, 55):
        b.add_window(x, 'W', y=up + 2)
    c.stamp_prop((W - 13) // 2, E - 14, CROSS)
    dx = b.get_door_x()
    b.add_doorway()
    draw_hood(c, dx - 4, ground - 1, 26, 'green')
    draw_posts(c, (dx - 3, dx + 17), ground + 4, g)
    return b


# ------------------------------------------------------------------ the street's premises
# M2.7 Part 1, where blobs buy: the market's three stalls, which sell vegetables, fish and milk, and the Draper's and the
# Fuel Store's fronts, which sell cloth and fuel. Each front comes in two looks so that a town with several draws one a
# building. They are made like the Bakery and the Smithy: signs are pictograms, nothing shows wealth, and none gets less care.
TRADE_SYM = {**SYM, **map_symbols(Q='LILAC_L', Z='LILAC', z='LILAC_S', q='LILAC_D', e='ICE_S', E='ICE_D',
                                  F='ROSE', f='ROSE_S', H='ROSE_L', D='WATER_D')}


class TradeCanvas(Canvas):
    """A canvas that also draws the lilac, ice, rose and dark water tones of cloth and canopies, and lays 8x8 icons
    over its art."""

    def __init__(self, w, h):
        super().__init__(w, h)
        self.over = []

    def render_image(self):
        im = add_outline(render_ascii(self.get_rows(), TRADE_SYM))
        for x, y, icon in self.over:
            im.alpha_composite(icon, (x, y))
        return im


class TradeBuilding(Building):
    """A standard building drawn on a TradeCanvas."""

    def __init__(self, w_tiles, **kw):
        super().__init__(w_tiles, **kw)
        self.c = TradeCanvas(self.W, self.H)


CRATE_CARROTS = [
    '.OgOGOgO.',
    'OGRRGRRGO',
    'ORRrRRrrO',
    'OOOOOOOOO',
    'OLwwwwwdO',
    'OOOOOOOOO',
]

CRATE_BEETS = [
    '.OgOgOgO.',
    'OUPUUPUUO',
    'OUUpUUpUO',
    'OOOOOOOOO',
    'OLwwwwwdO',
    'OOOOOOOOO',
]

ONIONS = ['.OO.', 'OSCO', 'OSsO', '.OO.', 'OSCO', 'OSsO', '.OO.']

FISH_TRAY = [           # fish laid on ice in a shallow tray
    '.OOOOOOOOOOOOOOOOO.',
    'OIWIKKkIWIKKkIWIKIO',
    'OIKKWkAIKKWkAIKKWIO',
    'OKKKKkaKKKKkaKKKKkO',
    'OOOOOOOOOOOOOOOOOOO',
    'OLwwwwwwwwwwwwwwwdO',
    'OOOOOOOOOOOOOOOOOOO',
]

JUG = [
    '.OaaO.',
    '.OWcO.',
    'OWWWcO',
    'OWaWcO',
    'OWWWcO',
    'OcccCO',
    '.OOOO.',
]

CHURN = [               # a steel milk can with a lid and a handle at each shoulder
    '..OOOO..',
    '.OKKKkO.',
    'OOkkkkOO',
    'OKOWkxOx',
    'OKOWkxOx',
    'OKKWkkxO',
    'OKWWkkxO',
    'OKKWkkxO',
    'OxxxxxxO',
    'OkkkkkxO',
    'OOOOOOOO',
]


class MarketStall:
    """A 48x48 (3x2 tiles) open stall built like draw_market_stall(): posts, a striped canopy over its valance, a brick counter
    and a coin sign on a chain. Only the canopy's colour and what lies on the counter change with the good. The canopies
    are green, blue and lilac, never teal (the merchants'), navy (the police's), red or orange (crime's)."""
    W, H = 48, 48
    GOODS = ('vegetables', 'fish', 'milk')
    CANOPY = {              # the teal canopy's letters swapped: stripe, valance fold and the lit top rows
        'vegetables': {'T': 'G', 't': 'l'},
        'fish': {'T': 'a', 't': 'D', 'g': 'A'},
        'milk': {'T': 'Z', 't': 'q', 'g': 'Q'},
    }
    HANG = ((6, 17), (13, 19))      # where the fish stall hangs two fish from its rail

    def __init__(self, good):
        counters = {'vegetables': self._draw_vegetables, 'fish': self._draw_fish, 'milk': self._draw_milk}
        if good not in counters:
            raise ValueError(f'a stall sells one of {self.GOODS}, not {good!r}')
        self.good, self.counter = good, counters[good]

    def draw_sprite(self):
        c = TradeCanvas(self.W, self.H)
        ct = draw_stall_frame(c)
        c.swap(0, 0, self.W - 1, 13, self.CANOPY[self.good])
        c.draw_vline(self.W // 2, 14, 15, 'x')                      # the coin sign on a short chain
        c.stamp_prop(self.W // 2 - 2, 16, COIN_SMALL)
        self.counter(c, ct)
        return Sprite(c, [3, 2], door=[self.W // 2, self.H - 2])

    def _draw_vegetables(self, c, ct):
        for x, crate in ((5, CRATE_CARROTS), (16, CRATE_GREENS), (27, CRATE_BEETS)):
            c.stamp_prop(x, ct - 5, crate)
        c.draw_vline(38, 14, 15, 'w')
        c.stamp_prop(36, 16, ONIONS)

    def _draw_fish(self, c, ct):
        c.stamp_prop(5, ct - 6, FISH_TRAY)
        c.stamp_prop(25, ct - 5, CRATE_FISH)
        c.stamp_prop(36, ct - 5, BUCKET)
        fish = icons.draw_icon(icons.CARRY_8['fish'], 8, 'fish')
        for x, y in self.HANG:
            c.draw_vline(x + 3, 14, y - 1, 'w')
            c.over.append((x, y, fish))

    def _draw_milk(self, c, ct):
        for x in (7, 15, 23):
            c.stamp_prop(x, ct - 6, JUG)
        c.stamp_prop(32, ct - 10, CHURN)


CLOTH = [               # a bolt folded over twice: lilac on ice
    '..QQQQQQQ..',
    '.QZZZZZZZz.',
    '.qqqqqqqqq.',
    '.IiiiiiiiE.',
    '.eeeeeeeeE.',
]

LOGS = [                # a pile of log ends: three below, two above
    '..wSw.wSw..',
    '..SsS.SsS..',
    '..wSw.wSw..',
    'wSw.wSw.wSw',
    'SsS.SsS.SsS',
    'wSw.wSw.wSw',
]

FOLD_TONES = {          # a fold's top, front and shade symbols
    'lilac': 'QZz', 'ice': 'Iie', 'rose': 'HFf', 'cream': 'WCc', 'plum': 'ZUq',
}


def fold_stack(c, x, y, tone, w=4):
    """A stack of folded cloth, 3 rows high: lit top, front, shaded foot."""
    for dy, ch in enumerate(FOLD_TONES[tone]):
        c.draw_hline(x, x + w - 1, y + dy, ch)


def build_banner(tone):
    """A length of cloth hung from a rail: 6 wide with its outline, a lit left edge, a shaded right edge, a notched hem."""
    top, mid, low = FOLD_TONES[tone]
    return ['OOOOOO', *[f'O{top}{mid}{mid}{low}O'] * 14, f'O{low * 4}O', f'O{top}O{mid}O{low}', '.O.O.O']


class ShopFront(ABC):
    """A 64x48 (4x2 tiles) shop on the standard building shell. `NAME` is its sprite; each building of a trade draws one
    of the trade's looks."""
    NAME = ''

    def draw_sprite(self):
        b = TradeBuilding(4)
        b.door = [self.draw(b), b.g]
        return b

    @abstractmethod
    def draw(self, b):
        """Draw this front on the building b and return the column where people enter."""


def draw_draper_shell(b):
    """What both Draper looks share under their window or rail: a clay roof over a cream wall and a doorway."""
    b.draw_roof('terracotta', 'tile')
    b.draw_wall('cream')
    b.add_doorway(b.wx1 - 21)


def draw_draper_trim(b):
    """The lilac and cream awning, its shadow on the wall and the folded-bolt sign, drawn over the window or rail."""
    c, E = b.c, b.E
    c.stamp_prop(b.wx0 - 2, E, build_awning(b.wx1 - b.wx0 + 5, 'Z', 'q', 'C', 'c'))
    c.swap(b.wx0, E + 7, b.wx1, E + 7, SHADE)
    c.stamp_prop(b.W // 2 - 7, E - 11, sign_board(CLOTH))


class DraperBolts(ShopFront):
    """Cloth shown in the window: folded bolts on two shelves."""
    NAME = 'shop_draper_bolts'

    def draw(self, b):
        c, wx, wy = b.c, b.wx0 + 3, b.E + 8
        draw_draper_shell(b)
        c.stamp(wx, wy, build_window('w', w=22, h=11))
        for row, tones in ((wy + 2, ('lilac', 'ice', 'rose', 'cream')), (wy + 6, ('rose', 'lilac', 'cream', 'ice'))):
            for i, tone in enumerate(tones):                     # a stack to a pane half
                fold_stack(c, wx + 2 + i * 4 + (i >= 2), row, tone)
        c.stamp_prop(wx + 23, b.E + 9, LANTERN)
        draw_draper_trim(b)
        return b.wx1 - 12


class DraperRail(ShopFront):
    """Cloth hung out on a rail beside the door."""
    NAME = 'shop_draper_rail'

    def draw(self, b):
        c, E, x0 = b.c, b.E, b.wx0 + 3
        draw_draper_shell(b)
        for row, ch in enumerate('OLwO'):
            c.draw_hline(x0, x0 + 22, E + 8 + row, ch)
        for i, tone in enumerate(('lilac', 'ice', 'rose', 'plum')):
            c.stamp_prop(x0 + 1 + i * 5, E + 11, build_banner(tone))
        c.stamp_prop(x0 + 24, E + 9, LANTERN)
        draw_draper_trim(b)
        return b.wx1 - 12


class FuelStoreShed(ShopFront):
    """Firewood in an open log shed, with a woodpile out front."""
    NAME = 'shop_fuel-store_shed'

    def draw(self, b):
        c, g = b.c, b.g
        b.draw_roof('shingle', 'shingle')
        b.draw_wall('wood', 'log', plinth=None)
        ox0, ox1 = b.wx0 + 3, b.wx0 + 30
        c.fill_rect(ox0, g - DOOR_H + 1, ox1, g, 'O')                 # an open front on the logs inside
        c.fill_rect(ox0 + 1, g - DOOR_H + 2, ox1 - 1, g, 'd')
        c.draw_hline(ox0 + 1, ox1 - 1, g - DOOR_H + 2, 'n')
        c.stand_prop(ox0 + 1, log_pile([6, 5, 4]))
        c.stand_prop(b.wx1 - 22, log_pile([5, 4, 3]))
        c.stamp_prop(b.W // 2 - 7, b.E - 11, sign_board(LOGS))
        return (ox0 + ox1 + 1) // 2


class FuelStoreStack(ShopFront):
    """Firewood in a long stack along the front, under a lean-to awning."""
    NAME = 'shop_fuel-store_stack'

    def draw(self, b):
        c, E = b.c, b.E
        b.draw_roof('thatch', 'thatch')
        b.draw_wall('wood', 'vboard', plinth=None)
        b.add_doorway(b.wx1 - 21)
        c.stamp_prop(b.wx0 - 2, E, build_awning(b.wx1 - b.wx0 + 5, 'L', 'w', 'S', 's'))
        c.swap(b.wx0, E + 7, b.wx1, E + 7, SHADE)
        c.stand_prop(b.wx0 + 1, log_pile([8, 7, 6]))
        c.stamp_prop(b.W // 2 - 7, E - 11, sign_board(LOGS))
        return b.wx1 - 12


SPRITES = [
    ('civic_clinic', draw_clinic),
    ('civic_police-station', draw_police),
    ('civic_school', draw_school),
    ('civic_town-hall', draw_town_hall),
    ('civic_records-office', draw_records_office),
    ('civic_courthouse', draw_courthouse),
    ('civic_jail', draw_jail),
    ('shop_general', draw_shop),
    ('shop_market-stall', draw_market_stall),
    ('shop_market-stall_closed', lambda: draw_market_stall(False)),
    ('shop_warehouse', draw_warehouse),
    ('work_farm', draw_farm),
    ('work_pasture', draw_pasture),
    ('work_dock', draw_dock),
    ('work_lumber-camp', draw_lumber_camp),
    ('work_quarry', draw_quarry),
    ('work_mine', draw_mine),
    ('work_fuel-works', draw_fuel_works),
    ('work_workshop', draw_workshop),
    ('shop_inn', draw_inn),
    ('shop_bakery', draw_bakery),
    ('work_smithy', draw_smithy),
    ('work_stable', draw_stable),
    ('farm_barn', draw_barn),
    ('farm_granary', draw_granary),
    ('farm_shed', draw_shed),
    ('work_watermill', draw_watermill),
    ('civic_town-hall_large', draw_large_town_hall),
    ('civic_courthouse_large', draw_large_courthouse),
    ('civic_library_large', draw_large_library),
    ('civic_school_large', draw_large_school),
    ('civic_clinic_large', draw_large_clinic),
    *[(f'shop_market-stall_{good}', MarketStall(good).draw_sprite) for good in MarketStall.GOODS],
    *[(front.NAME, front().draw_sprite) for front in (DraperBolts, DraperRail, FuelStoreShed, FuelStoreStack)],
]


def build():
    sheet = Sheet('buildings')
    for name, fn in SPRITES:
        s = fn()
        im = s.c.render_image()
        anchor = s.anchor or (im.width // 2, im.height - 1)
        door = {'door': s.door} if s.door else {}
        add_with_snow(sheet, name, im, lambda: fn().c.render_image(), anchor=anchor, footprint=s.footprint, **door)
    return sheet


if __name__ == '__main__':
    build().save()
