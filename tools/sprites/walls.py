"""Town walls: grey stone runs, square corner towers and gates for the walled capitals and cities
of M3.1 part 2, and a log palisade for towns. They are drawn look-only: no sim rule reads them.

GBA-era top-down pixel art in three-quarter view, lit from the top left, in the fort's coursed
stone (military.py) and finished with the shared 1-px OUTLINE ring. Tops are drawn at full depth
and raised by their height: a horizontal run's walkway stands 24 px up, over the 22-px blob, and
the towers, gatehouse and side-gate pier stand 32 px up. Merlons repeat every 8 px, so a run of
any length tiles.

- A horizontal run tiles side by side (`joins` lr) and shows its face. A vertical run is drawn
  flat, its walkway over its own tiles (`joins` u, as the fences do): a raised top would hide a
  side gate's road, as it hides whatever lies behind it.
- Corner towers are 2x2 tiles, flush with the outside of both runs.
- The front gate is a 2-tile gatehouse in a horizontal run: a stone arch with its doors open
  against the passage. A side gate is a 2-tile gap in a vertical run: a tall pier at its north
  end carries the open door on its face, and a flat end cap closes the walkway at its south end.
- An octagon's cuts are diagonal runs, in stone and in palisade (owner, 12 October 2026): a horizontal run's
  face sheared at 45 degrees, one tile a step. `_diagonal-up` climbs to the right, for the NW and SE cuts, and
  `_diagonal-down` falls to the right, for NE and SW. They are summer only, and each carries an explicit anchor,
  the tile's ground point, which is not the sprite's bottom centre.
- No flags, banners or heraldry (content rule 6).

Build: python tools/sprites/walls.py
"""
from abc import ABC, abstractmethod

from buildings import Canvas, add_with_snow, is_snowing
from military import get_top_symbols
from spritekit import TILE, Sheet

WALL_RISE = 24
TALL_RISE = 32
COURSE = ['Kkkkkkkx', 'kkkkkkkx', 'kkkkkkkx', 'xxxxxxxx']
RIM = (4, 3, 3, 3, 4, 3, 3, 3, 4)       # merlon and crenel widths along a 30-px rim, corners first
PIER_RIM = (3, 2, 4, 2, 3)              # the same along a 14-px pier
ARCH = (5, 3, 2, 1, 1)                  # how far each row under the crown of the gate's arch is inset
SLIT = ['.OO.', 'OxxO', 'OxxO', 'OxxO', 'OxxO', 'OxxO', 'OOOO']
HATCH = ['OOOOOO', 'OLwwdO', 'OwwwdO', 'OOOOOO']


def run_merlon(i):
    """Merlons straddle the tile edges, 4 px on and 4 off, so neighbouring pieces join."""
    return i % 8 in (6, 7, 0, 1)


def compute_rim(widths):
    cols, x = set(), 0
    for i, w in enumerate(widths):
        if i % 2 == 0:
            cols.update(range(x, x + w))
        x += w
    return cols.__contains__


def draw_parapet(c, x0, y, width, is_merlon, far):
    """Three rows of parapet seen from the front. The far side's crenels open on the sky and the
    near side's show the walkway."""
    lit = get_top_symbols()[0]
    for i in range(width):
        if is_merlon(i):
            face = 'k' if is_merlon(i + 1) else 'x'
            column = (lit, face, face)
        else:
            column = ('.', '.', lit) if far else ('O', 'x', lit)
        for dy, ch in enumerate(column):
            c.put(x0 + i, y + dy, ch)


def draw_side_parapet(c, x, y0, y1, west):
    """A parapet seen from above along a run's side: 2-px merlons every 8 px, south faces in shade."""
    lit, plain, shade = get_top_symbols()
    for y in range(y0, y1 + 1):
        k = (y - y0) % 8
        if k >= 3:
            ch = shade
        else:
            ch = lit if west else plain
        c.draw_hline(x, x + 1, y, ch)


def draw_deck(c, x0, y0, x1, y1):
    """Flagstones open to the sky, a step paler than the faces; snow when snowing."""
    if is_snowing():
        c.fill_rect(x0, y0, x1, y1, 'W')
    else:
        c.fill_pattern(x0, y0, x1, y1, ['KKKKKKKk'] * 3 + ['k' * 8], stagger=4)


def draw_walkway_down(c):
    """A vertical run's walkway seen from above, over its own tile, with cols 0 and 15 left for the outline."""
    draw_side_parapet(c, 1, 0, TILE - 1, west=True)
    draw_deck(c, 3, 0, 12, TILE - 1)
    c.draw_vline(3, 0, TILE - 1, get_top_symbols()[2])
    draw_side_parapet(c, 13, 0, TILE - 1, west=False)


def draw_face(c, x0, y0, x1, y1, edges=True):
    c.fill_pattern(x0, y0, x1, y1, COURSE, stagger=4)
    if edges:
        c.draw_vline(x0, y0, y1, 'K')
        c.draw_vline(x1, y0, y1, 'x')


def draw_arch(c, x0, x1, crown, ground, ch):
    for y in range(crown, ground + 1):
        inset = ARCH[y - crown] if y - crown < len(ARCH) else 0
        c.draw_hline(x0 + inset, x1 - inset, y, ch)


class WallPiece(ABC):
    """A piece of town wall: its footprint in tiles, how high its top stands, and the edges it joins."""

    def __init__(self, name, tiles, rise, joins):
        self.name = name
        self.tiles = tiles
        self.rise = rise
        self.joins = joins

    @abstractmethod
    def draw(self, c):
        """Draw onto a canvas of the footprint plus the rise; the last row stays clear for the ground outline."""

    def render_image(self):
        w, h = self.tiles
        c = Canvas(w * TILE, h * TILE + self.rise)
        self.draw(c)
        return c.render_image()

    def add_to(self, sheet):
        meta = {'footprint': list(self.tiles)}
        if self.joins is not None:
            meta['joins'] = self.joins
        add_with_snow(sheet, self.name, self.render_image(), self.render_image, **meta)


class Wall(WallPiece):
    """One tile of a run: across the view with its face, or down it, flat."""

    def __init__(self, axis):
        across = axis == 'horizontal'
        super().__init__(f'wall_{axis}', (1, 1), WALL_RISE if across else 0, 'lr' if across else 'u')
        self.axis = axis

    def draw(self, c):
        if self.axis != 'horizontal':
            draw_walkway_down(c)
            return
        draw_parapet(c, 0, 1, TILE, run_merlon, far=True)
        draw_deck(c, 0, 4, TILE - 1, 12)
        c.draw_hline(0, TILE - 1, 4, get_top_symbols()[2])
        draw_parapet(c, 0, 13, TILE, run_merlon, far=False)
        draw_face(c, 0, TILE, TILE - 1, c.h - 2, edges=False)


class Tower(WallPiece):
    """A square corner tower of 2x2 tiles, standing 8 px over the walkway."""

    def __init__(self):
        super().__init__('wall_tower', (2, 2), TALL_RISE, None)

    def draw(self, c):
        right, near = c.w - 2, c.h - 1 - self.rise
        shade = get_top_symbols()[2]
        draw_parapet(c, 1, 1, right, compute_rim(RIM), far=True)
        draw_side_parapet(c, 1, 4, near - 3, west=True)
        draw_deck(c, 3, 4, right - 2, near - 3)
        c.draw_hline(3, right - 2, 4, shade)
        c.draw_vline(3, 4, near - 3, shade)
        draw_side_parapet(c, right - 1, 4, near - 3, west=False)
        draw_parapet(c, 1, near - 2, right, compute_rim(RIM), far=False)
        draw_face(c, 1, near + 1, right, c.h - 2)
        c.stamp(c.w // 2 - 2, near + 8, SLIT)
        if not is_snowing():
            c.stamp(c.w // 2 - 3, 12, HATCH)


class Gate(WallPiece):
    """The front gate: a 2-tile gatehouse with a stone arch over the road and its doors open."""

    def __init__(self):
        super().__init__('wall_gate_front', (2, 1), TALL_RISE, 'lr')

    def draw(self, c):
        right, near, ground = c.w - 2, c.h - 1 - self.rise, c.h - 2
        draw_parapet(c, 1, 1, right, compute_rim(RIM), far=True)
        draw_deck(c, 1, 4, right, near - 3)
        c.draw_hline(1, right, 4, get_top_symbols()[2])
        draw_parapet(c, 1, near - 2, right, compute_rim(RIM), far=False)
        draw_face(c, 1, near + 1, right, ground)
        draw_arch(c, 3, c.w - 4, ground - 24, ground, 'K')            # the ring of arch stones
        for y in (ground - 12, ground - 6):
            c.draw_hline(3, 4, y, 'x')
            c.draw_hline(c.w - 5, c.w - 4, y, 'x')
        draw_arch(c, 5, c.w - 6, ground - 22, ground, '_')            # the opening, where the road shows
        c.fill_rect(c.w // 2 - 2, ground - 25, c.w // 2 + 1, ground - 22, 'K')
        c.draw_vline(c.w // 2 + 1, ground - 25, ground - 22, 'x')     # keystone
        for y in range(ground - 18, ground + 1):                 # the leaves, folded back
            band = y in (ground - 15, ground - 5)
            c.draw_hline(6, 7, y, 'x' if band else 'w')
            c.draw_hline(c.w - 8, c.w - 7, y, 'x' if band else 'w')
            if not band:
                c.put(7, y, 'd')
                c.put(c.w - 8, y, 'L')


class GatePier(WallPiece):
    """One end of a side gate's 2-tile gap. The north end is a tall pier whose face carries the open
    door, folded back against the passage; the south end caps the flat walkway with a parapet."""

    def __init__(self, end):
        north = end == 'north'
        super().__init__(f'wall_gate_side-{end}', (1, 1), TALL_RISE if north else 0, 'u' if north else '')
        self.north = north

    def draw(self, c):
        if not self.north:
            draw_walkway_down(c)
            c.fill_rect(1, 0, TILE - 2, 3, '_')
            draw_parapet(c, 1, 1, TILE - 2, compute_rim(PIER_RIM), far=True)
            return
        right, near, ground = c.w - 2, c.h - 1 - self.rise, c.h - 2
        draw_parapet(c, 1, 1, right, compute_rim(PIER_RIM), far=True)
        draw_deck(c, 1, 4, right, near - 3)
        c.draw_hline(1, right, 4, get_top_symbols()[2])
        draw_parapet(c, 1, near - 2, right, compute_rim(PIER_RIM), far=False)
        draw_face(c, 1, near + 1, right, ground)
        top = ground - 17                                        # the open door
        c.fill_rect(2, top, c.w - 3, ground, 'O')
        c.fill_rect(3, top + 1, c.w - 4, ground, 'w')
        c.draw_vline(3, top + 1, ground, 'L')
        for x in (6, 9):
            c.draw_vline(x, top + 1, ground, 'd')
        for y in (top + 4, ground - 4):
            c.draw_hline(3, c.w - 4, y, 'x')


# ------------------------------------------------------------------ the palisade
# Towns get a wall of sharpened logs (owner, 10 October 2026), laid out like the stone wall: a
# horizontal run shows its face and a vertical run is drawn flat, as two staggered lines of points
# seen from above. A thick post closes a run's end, the front gate is a 2-tile timber gateway in a
# horizontal run, and a side gate is a 2-tile gap in a vertical run between a tall gatepost and
# an end post; its door folds flat against the run, edge-on to the view.

PALISADE_RISE = 10      # logs stand 24 px, lower than the stone wall
POST_RISE = 14          # corner posts stand 4 px over the logs
GATE_RISE = 22          # gateposts stand 36 px, giving the gateway 25 px of headroom
DROP = (0, 1, 0, 2)     # how far each 4-px log's point sits under the tallest, repeating every tile
LINE = 4                # left column of a vertical run's points; posts stand on the same 8 px


def log(c, x, top, ground, width=4):
    """An upright log sharpened to a point, lit on its left; under snowfall its point is capped."""
    for y in range(top, ground + 1):
        k = y - top
        inset = max(0, (width - 2 - 2 * k) // 2)
        x0, x1 = x + inset, x + width - 1 - inset
        if is_snowing() and k < 2:
            c.draw_hline(x0, x1, y, 'W')
            c.put(x1, y, 'I' if k else 'W')
            continue
        c.put(x0, y, 'L')
        c.draw_hline(x0 + 1, x1 - 1, y, 'w')
        c.put(x1, y, 'd')


def draw_logs(c, x0, x1, top, ground):
    for x in range(x0, x1, 4):
        log(c, x, top + DROP[x // 4 % 4], ground)


def draw_beam(c, x0, x1, y):
    """A binding beam across the logs, lit on top, with its shadow on the logs under it."""
    c.draw_hline(x0, x1, y, 'W' if is_snowing() else 'L')
    c.draw_hline(x0, x1, y + 1, 'w')
    c.draw_hline(x0, x1, y + 2, 'd')


def draw_log_points(c, y0, y1):
    """A vertical run seen from above: each log's point shows over the one in front of it. The
    second line is staggered 2 px and starts above y0, so its points join the tile above."""
    for y in range(y0, y1, 4):
        log(c, LINE, y, y + 3)
    for y in range(y0 - 2, y1, 4):
        log(c, LINE + 4, y, y + 3)


def post(c, top, ground):
    log(c, LINE, top, ground, width=8)


def draw_gatepost(c, x, width, ground):
    """A post as tall as the gateway, lashed in two places."""
    log(c, x, ground - 35, ground, width)
    for y in (ground - 22, ground - 9):
        c.draw_hline(x + 1, x + width - 2, y, 'd')


class Palisade(WallPiece):
    """One tile of a run: across the view with its face, or down it, flat."""

    def __init__(self, axis):
        across = axis == 'horizontal'
        super().__init__(f'palisade_{axis}', (1, 1), PALISADE_RISE if across else 0, 'lr' if across else 'u')
        self.axis = axis

    def draw(self, c):
        if self.axis != 'horizontal':
            draw_log_points(c, 0, TILE)
            return
        ground = c.h - 2
        draw_logs(c, 0, TILE, ground - 23, ground)
        draw_beam(c, 0, TILE - 1, ground - 15)


class PalisadeCorner(WallPiece):
    """A thick post on a vertical run's line, closing the end of a horizontal run beside it. `both` has logs on
    both sides, for a vertex where a straight run meets a cut: one-sided posts would leave a gap between the
    post and the cut's first log."""

    JOINS = {'left': 'ur', 'right': 'ul', 'both': 'lr'}
    LOGS = {'left': (8, TILE), 'right': (0, 8), 'both': (0, TILE)}

    def __init__(self, side):
        super().__init__(f'palisade_corner_{side}', (1, 1), POST_RISE, self.JOINS[side])
        self.side = side

    def draw(self, c):
        ground = c.h - 2
        x0, x1 = self.LOGS[self.side]
        draw_logs(c, x0, x1, ground - 23, ground)
        draw_beam(c, x0, x1 - 1, ground - 15)
        post(c, ground - 27, ground)


class PalisadeGate(WallPiece):
    """The front gate: gateposts and a lintel carrying a row of points, its leaves folded back."""

    def __init__(self):
        super().__init__('palisade_gate_front', (2, 1), GATE_RISE, 'lr')

    def draw(self, c):
        ground, right = c.h - 2, c.w - 6
        lintel = ground - 27
        draw_logs(c, 6, right, lintel - 6, lintel - 1)
        draw_beam(c, 0, c.w - 1, lintel)
        for x in (0, right):
            draw_gatepost(c, x, 6, ground)
        for y in range(lintel + 3, ground + 1):                  # the leaves, folded back
            band = y in (lintel + 7, ground - 5)
            c.draw_hline(6, 7, y, 'd' if band else 'w')
            c.draw_hline(right - 2, right - 1, y, 'd' if band else 'w')
            if not band:
                c.put(7, y, 'd')
                c.put(right - 2, y, 'L')


class PalisadeGatePost(WallPiece):
    """One end of a side gate's 2-tile gap: a gatepost as tall as the front gate's at the north end,
    and at the south end the flat run's last point, a thick end post."""

    def __init__(self, end):
        north = end == 'north'
        super().__init__(f'palisade_gate_side-{end}', (1, 1), GATE_RISE if north else 0, 'u' if north else '')
        self.north = north

    def draw(self, c):
        if self.north:
            draw_gatepost(c, LINE, 8, c.h - 2)
            return
        draw_log_points(c, 8, TILE)
        post(c, 1, 8)


# ------------------------------------------------------------------ the diagonal runs
# The cuts of an octagonal ring (M3.1 part 4, owner, 12 October 2026), one tile a step: a horizontal run's
# face sheared at 45 degrees, in stone and in palisade.

class Diagonal(WallPiece):
    """One tile of a cut: the front run sheared to climb to the right (`up`, for the NW and SE cuts) or to fall
    to the right (`down`, for NE and SW). Its wall line crosses the tile corner to corner, `line` rows down the
    front run's canvas, and the sprite carries on past the tile at both ends, so a chain of tiles is one
    unbroken wall. Stone repaints its `face` rows in level courses, since sheared ones read as a net."""

    MARGIN = 1

    def __init__(self, front, rising, line, face=None):
        side = 'up' if rising else 'down'
        super().__init__(front.name.replace('horizontal', f'diagonal-{side}'), (1, 1), front.rise + TILE - 1, None)
        self.front, self.rising, self.face = front, rising, face
        self.anchor = (TILE // 2, line + TILE - 1)

    def compute_lift(self, x):
        return TILE - 1 - x if self.rising else x

    def render_image(self):
        """Outlined with a spare column each side, which holds the neighbouring tiles' art, so the outline at
        the tile's edges is the chain's; then cropped back to the tile."""
        c = Canvas(TILE + 2 * self.MARGIN, TILE + self.rise)
        self.draw(c)
        return c.render_image().crop((self.MARGIN, 0, self.MARGIN + TILE, c.h))

    def list_columns(self, c):
        """The tile's columns, and any spare ones beside them on the canvas, as (tile x, canvas x)."""
        margin = (c.w - TILE) // 2
        return [(x, x + margin) for x in range(-margin, TILE + margin)]

    def draw(self, c):
        profile = Canvas(TILE, self.front.rise + TILE)
        self.front.draw(profile)
        rows = profile.get_rows()
        for x, cx in self.list_columns(c):
            for y, row in enumerate(rows):
                c.put(cx, y + self.compute_lift(x), row[x % TILE])
        if self.face:
            self.lay_courses(c)

    def lay_courses(self, c):
        first, last = self.face
        for x, cx in self.list_columns(c):
            top = first + self.compute_lift(x)
            c.fill_pattern(cx, top, cx, last + self.compute_lift(x), COURSE, stagger=4, ox=x, oy=top)

    def add_to(self, sheet):
        """Summer only, with no snow twin to shear, and at its own anchor: the sprite stands far taller than its tile."""
        sheet.add(self.name, self.render_image(), anchor=self.anchor, footprint=list(self.tiles))


STONE_RUN, LOG_RUN = Wall('horizontal'), Palisade('horizontal')
PIECES = (STONE_RUN, Wall('vertical'), Tower(), Gate(), GatePier('north'), GatePier('south'),
          LOG_RUN, Palisade('vertical'), PalisadeCorner('left'), PalisadeCorner('right'), PalisadeCorner('both'),
          PalisadeGate(), PalisadeGatePost('north'), PalisadeGatePost('south'),
          *(Diagonal(STONE_RUN, rising, line=STONE_RUN.rise + TILE // 2, face=(TILE, STONE_RUN.rise + TILE - 2))
            for rising in (True, False)),
          *(Diagonal(LOG_RUN, rising, line=LOG_RUN.rise + TILE - 2) for rising in (True, False)))


def build():
    sheet = Sheet('walls')
    for piece in PIECES:
        piece.add_to(sheet)
    return sheet


if __name__ == '__main__':
    build().save()
