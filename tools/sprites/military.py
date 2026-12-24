"""Military: the barracks, a road watchtower, a small fort and their map icons.

The military defends and patrols the roads; it never polices towns (docs/plan/military.md). So
nothing here borrows the police navy or badge, and nothing glorifies: no flags, banners,
heraldry, weapons on show or battle damage. The barracks' sign is the soldier's helmet.

GBA-era top-down pixel art in three-quarter view, lit from the top left, finished with the
shared 1-px OUTLINE ring. Roofs, walls and doorways come from buildings.py, so the barracks
shares the eave line and doorway of the civic buildings. Set pieces anchor at the bottom centre
of their footprint, and the fort is stamped together from ringed parts, back to front.

Build: python tools/sprites/military.py
"""
import buildings
from buildings import Building, Canvas, add_with_snow, draw_hip_roof, is_snowing, draw_wall
from landmarks import outline_rows
from spritekit import Sheet, add_outline, render_ascii, hash_xy, pad_image

KEY = buildings.SYM

HELMET_SIGN = [         # the soldier's kettle hat on a plain plaque
    'OOOOOOOOOOOOO',
    'OLwwwwwwwwwdO',
    'OwCCCCCCCCCdO',
    'OwCCCWKkCCCdO',
    'OwCCWKKKkCCdO',
    'OwCCKKKKkCCdO',
    'OwCxxxxxxxCdO',
    'OwCxCCCCCxcdO',
    'OwCCCCCCCCcdO',
    'OdddddddddddO',
    'OOOOOOOOOOOOO',
]


def draw_barracks():
    b = Building(4)
    c = b.c
    b.draw_roof('shingle', 'shingle')
    b.draw_wall('sand')
    c.draw_hline(b.wx0, b.wx1, b.E + 1, 'd')                       # timber beam under the eave
    c.draw_hline(b.wx0, b.wx1, b.E + 2, 'w')
    for x in (b.wx0, b.wx1 - 1):                              # corner posts
        c.fill_rect(x, b.E + 3, x + 1, b.g - 3, 'w')
        c.draw_vline(x, b.E + 3, b.g - 3, 'L')
    c.draw_vline(b.wx1, b.E + 3, b.g - 3, 'd')
    b.add_doorway()
    for x in (8, 14, b.W - 20, b.W - 14):                     # two pairs of narrow windows, mirrored
        c.stamp(x, b.E + 6, buildings.NARROW_WINDOW)
        c.draw_hline(x, x + 4, b.E + 17, 'K')
    c.stamp_prop((b.W - 13) // 2, b.E - 10, HELMET_SIGN)
    return b, [b.get_door_x() + 9, b.g]


def draw_watchtower():
    W, H = 32, 64
    c = Canvas(W, H)
    g = H - 2
    for i, w in enumerate((4, 8, 12, 16, 20, 24, 28, 30)):    # shingle pyramid roof
        x0, x1 = W // 2 - w // 2, W // 2 + w // 2 - 1
        for x in range(x0, x1 + 1):
            ch = 'L' if x < W // 2 - w // 4 else 'd' if x > W // 2 + w // 4 - 1 else 'w'
            if i % 3 == 2 and x0 < x < x1:
                ch = {'L': 'w', 'w': 'd', 'd': 'd'}[ch]
            c.put(x, 1 + i, ch)
    c.draw_hline(1, W - 2, 9, 'w')
    if is_snowing():
        c.swap(0, 1, W - 1, 9, {'L': 'W', 'w': 'W', 'd': 'I'})
    c.draw_hline(1, W - 2, 10, 'd')
    c.draw_hline(3, W - 4, 11, 'O')
    c.fill_rect(4, 12, W - 5, 23, 'd')                             # the lookout's shaded inside
    for x in (3, W - 6):                                      # corner posts
        c.draw_vline(x, 12, 23, 'L')
        c.draw_vline(x + 1, 12, 23, 'w')
        c.draw_vline(x + 2, 12, 23, 'O')
    c.draw_vline(W - 4, 12, 23, 'w')
    c.draw_vline(W - 5, 12, 23, 'L')
    c.draw_vline(W - 6, 12, 23, 'O')
    for y in (18, 21):                                        # plank railing
        c.draw_hline(3, W - 4, y - 1, 'O')
        c.draw_hline(3, W - 4, y, 'L')
        c.draw_hline(3, W - 4, y + 1, 'w')
    c.draw_hline(1, W - 2, 24, 'O')                                # platform edge
    c.draw_hline(1, W - 2, 25, 'L')
    c.draw_hline(1, W - 2, 26, 'w')
    c.draw_hline(1, W - 2, 27, 'd')
    span = g - 31
    for y in range(28, g - 3):
        t = (y - 28) / span
        c.put(round(8 - t), y, 'd')                           # back legs, in shade
        c.put(round(W - 9 + t), y, 'd')
        lx = round(5 - 3 * t)                                 # front legs, splayed
        c.put(lx, y, 'L')
        c.put(lx + 1, y, 'w')
        c.put(W - 2 - lx, y, 'w')
        c.put(W - 1 - lx, y, 'd')
    for y0, y1 in ((30, 44), (44, 58)):                       # cross braces between the front legs
        for y in range(y0, y1 + 1):
            t = (y - y0) / (y1 - y0)
            lx = round(5 - 3 * (y - 28) / span) + 2
            rx = W - 1 - lx
            c.put(round(lx + t * (rx - lx)), y, 'w')
            c.put(round(rx - t * (rx - lx)), y, 'w')
    for y in range(28, g - 3):                                # ladder
        c.put(13, y, 'w')
        c.put(18, y, 'd')
        if y % 3 == 0:
            c.draw_hline(14, 17, y, 'L')
    for x in (1, W - 7):                                      # stone footings
        c.stand_prop(x, ['OOOOOOO', 'OKKKKkO', 'OkkkkxO', 'OOOOOOO'])
    return c


# ------------------------------------------------------------------ fort
def get_top_symbols():
    """Lit, plain and shaded symbols for surfaces open to the sky: stone, or snow."""
    return ('W', 'W', 'I') if is_snowing() else ('K', 'k', 'x')


def draw_merlons(w, far):
    """Merlons along a parapet, 3 px wide and 3 apart: lit caps over their faces, with the parapet's
    lit top between them. Far-side gaps open on the sky; near-side gaps show the shaded walkway."""
    cap = get_top_symbols()[0]
    gap = ('.', '.', cap) if far else ('O', 'x', cap)
    rows = ['', '', '']
    for x in range(w):
        face = 'x' if x % 6 == 2 else 'k'
        for r, ch in enumerate((cap, face, face) if x % 6 < 3 else gap):
            rows[r] += ch
    return rows


def draw_stone_face(w, h, oy=0):
    """Coursed stone, lit on its left edge and shaded on its right."""
    c = Canvas(w, h)
    c.fill_pattern(0, 0, w - 1, h - 1, ['Kkkkkkkx', 'kkkkkkkx', 'kkkkkkkx', 'xxxxxxxx'], stagger=4, oy=oy)
    c.draw_vline(0, 0, h - 1, 'K')
    c.draw_vline(w - 1, 0, h - 1, 'x')
    return c.get_rows()


def draw_tower(w, h):
    """A square tower: merlons round a deck seen from above, then its front face."""
    lit, plain, shade = get_top_symbols()
    deck = [lit + shade * (w - 1), lit + plain * (w - 2) + shade]
    top = draw_merlons(w, True) + deck + draw_merlons(w, False)
    return top + draw_stone_face(w, h - len(top))


def draw_curtain_wall(w, h, far=False):
    """A stretch of wall: merlons, then the face."""
    return draw_merlons(w, far) + draw_stone_face(w, h - 3, oy=1)


def draw_gatehouse(w, h):
    """A raised stretch of wall over an arched gate of plain plank doors."""
    c = Canvas(w, h)
    c.stamp(0, 0, draw_curtain_wall(w, h))
    gate = buildings.build_doorway(inner='w', floor='w', h=h - 7)
    gx = (w - len(gate[0])) // 2
    c.stamp(gx, 7, gate)
    for dx in (3, 6, 12, 15):                                  # planks either side of where the leaves meet
        for y in range(9, h):
            if c.get(gx + dx, y) == 'w':
                c.put(gx + dx, y, 'd')
    c.draw_vline(gx + 9, 8, h - 1, 'O')
    c.draw_hline(gx + 3, gx + len(gate[0]) - 4, 6, 'K')            # lit course over the arch
    return c.get_rows()


def draw_walkway(h, side):
    """A side wall seen from above: merlons notching its outer edge, the walkway, a drop to the yard."""
    lit, plain, shade = get_top_symbols()
    path = lit + plain * 4 + shade
    rows = []
    for y in range(h):
        merlon = (lit if side == 'left' else shade) if y % 5 < 3 else '.'
        rows.append(merlon + path if side == 'left' else path + merlon)
    return rows


def draw_yard_house(w):
    """A long plain storehouse against the back wall."""
    c = Canvas(w, 19)
    draw_hip_roof(c, 0, w - 1, 0, 9, 'shingle', 'shingle')
    c.draw_hline(2, w - 3, 10, 'O')
    draw_wall(c, 2, w - 3, 11, 18, 'sand', plinth=None)
    for x in (7, 15, w - 20, w - 12):
        c.stamp(x, 12, ['OOOOO', 'OAAAO', 'OaaaO', 'OOOOO'])
    c.stamp(w // 2 - 3, 12, ['OOOOOO', 'OddddO', 'OddddO', 'OddddO', 'OwwwwO', 'OwwwwO', 'OwwwwO'])
    return c.get_rows()


def draw_fort():
    W, H = 96, 64
    c = Canvas(W, H)
    earth, speck = ('W', 'I') if is_snowing() else ('s', 'S')
    c.fill_rect(9, 17, W - 10, 44, earth)                           # the packed-earth yard
    for y in range(17, 45):
        for x in range(9, W - 9):
            if hash_xy(x, y) % 9 == 0:
                c.put(x, y, speck)
    c.stamp_prop(13, 0, outline_rows(draw_curtain_wall(W - 26, 17, far=True)))         # back wall
    for x, side in ((1, 'left'), (W - 9, 'right')):
        c.stamp_prop(x, 14, outline_rows(draw_walkway(24, side)))                 # side walls
    for x in (0, W - 17):
        c.stamp_prop(x, 0, outline_rows(draw_tower(15, 22)))                      # back towers
    c.stamp_prop(20, 9, outline_rows(draw_yard_house(W - 40)))
    c.stamp_prop(14, 41, outline_rows(draw_curtain_wall(W - 28, 21)))                  # front wall
    c.stamp_prop(W // 2 - 15, 37, outline_rows(draw_gatehouse(30, 25)))
    for x in (0, W - 19):
        c.stamp_prop(x, 33, outline_rows(draw_tower(17, 29)))                     # front towers
    return c


# ------------------------------------------------------------------ map icons
# Silhouettes for the Region view (16 px) and the Country view (8 px), drawn as fills and ringed.
# The watchtowers rise into the tile above; all four carry `overlay`, like the wonder icons.
ICON16 = {
    'fort': [
        'K.Kx......K.Kx',
        'KKkx......KKkx',
        'KKkxK.K.K.KKkx',
        'KKkxKKKKkxKKkx',
        'KKkxkkkkkxKKkx',
        'KKkxkkkkkxKKkx',
        'KKkxkkddkxKKkx',
        'KKkxkkddkxKKkx',
        'xxxxxxddxxxxxx',
    ],
    'watchtower': [
        '......Lw......',
        '.....LLwd.....',
        '....LLwwdd....',
        '...LLwwwwdd...',
        '..LLwwwwwwdd..',
        '.wwwwwwwwwwwd.',
        '..Lddddddddw..',
        '..LLLLLLLLLw..',
        '.LLLLLLLLLLLw.',
        '..Lw......wd..',
        '..Lww....wwd..',
        '..Lw.w..w.wd..',
        '..Lw..ww..wd..',
        '..Lw.w..w.wd..',
        '.Lw.w....w.wd.',
        '.Lww......wwd.',
        '.Lw........wd.',
        'KKkx......KKkx',
    ],
}
ICON8 = {
    'fort': [
        'Kk..Kx',
        'KkKkKx',
        'KkddKx',
        'xxddxx',
    ],
    'watchtower': [
        '..Lw..',
        '.LLwd.',
        'Lwwwwd',
        '.Lddw.',
        '.LLLw.',
        '.L..d.',
        '.Lwwd.',
        'L....d',
    ],
}


def draw_icon(rows, size, name):
    if any(len(r) != size - 2 for r in rows):
        raise ValueError(f'map{size}_military_{name}: rows must be {size - 2} wide')
    im = add_outline(pad_image(render_ascii(rows, KEY)))
    if im.height < size:
        im = pad_image(im, 0, size - im.height, 0, 0)
    if im.height > size * 3 // 2:
        raise ValueError(f'map{size}_military_{name} rises too far: {im.height} rows')
    return im


# ------------------------------------------------------------------ sheet
def build():
    sheet = Sheet('military')
    b, door = draw_barracks()
    add_with_snow(sheet, 'building_barracks', b.c.render_image(), lambda: draw_barracks()[0].c.render_image(),
                  footprint=b.footprint, door=door)
    t = draw_watchtower()
    add_with_snow(sheet, 'military_watchtower', t.render_image(), lambda: draw_watchtower().render_image(),
                  footprint=[2, 1], door=[t.w // 2, t.h - 2])
    f = draw_fort()
    add_with_snow(sheet, 'military_fort', f.render_image(), lambda: draw_fort().render_image(),
                  footprint=[6, 3], door=[f.w // 2, f.h - 2])
    for size, icons in ((16, ICON16), (8, ICON8)):
        for name, rows in icons.items():
            sheet.add(f'map{size}_military_{name}', draw_icon(rows, size, name), overlay=True)
    return sheet


if __name__ == '__main__':
    build().save()
