"""Builds the tools the characters hold (public/models/characters/tools.glb) from the Fantasy Props
MegaKit (Quaternius Source, CC0), read as data only: one named node per tool, on the kit's props
colour map (saved at 1024, 512 and 256 px as tex-<size>/props.jpg, like the characters' own maps).
Colour maps only (normal and ORM maps dropped), the kit's vertex colours and extra UV sets dropped.

Every tool is turned and moved to one frame, so a hand holds any of them the same way
(src/data/characters.ts `tools` says how each sits in its hand bone):
  - the grip, GRIP m up the handle from its end, at the origin;
  - the handle along +y, its head (blade, hammer head) up;
  - the working edge (the axe's blade, the hoe's) toward +z.
The kit's tools stand with their handles along +y already (the axe's node turns it there), head up;
only which way the edge faces differs, so each gets a turn about y.

usage: python3 -I build_tools.py <quaternius-source dir> <the game's public/models/characters dir>"""
import math, os, re, subprocess, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'bench'))
from gltflib import Builder, Source  # noqa: E402

SOURCE, OUT = sys.argv[1:3]
PROPS = os.path.join(SOURCE, 'fantasy-props-megakit/Exports/glTF')
# How far up the handle from its end the hand grips (m): a fist's width in from the end.
GRIP = 0.08
# Each tool: its piece in the kit and the turn about y (degrees) that faces its edge to +z.
TOOLS = {
    'axe': ('Axe_Steel', 90),  # the blade is on its -x side
    'hammer': ('Hammer_Small_Bronze', 90),  # its faces along x
    'hoe': ('Hoe_Steel', -90),  # the blade is on its +x side
    'pickaxe': ('Pickaxe_Steel', 90),  # its points along x
}
SIZES = (1024, 512, 256)
MAP = 'props'
DROP = lambda name: name.startswith('COLOR_') or re.match(r'TEXCOORD_[1-9]', name) is not None


def lowest_y(src):
    """The tool's lowest point (its handle's end) in its scene's frame: the root node's rotation
    and scale applied to its mesh's bounds (the kit's tools have one node, one mesh)."""
    node = src.json['nodes'][src.json['scenes'][0]['nodes'][0]]
    acc = src.json['accessors'][src.json['meshes'][node['mesh']]['primitives'][0]['attributes']['POSITION']]
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    scale = node.get('scale', [1, 1, 1])
    # The y row of the rotation matrix, times the scale, over the box's corners.
    row = (2 * (x * y + w * z) * scale[0], (1 - 2 * (x * x + z * z)) * scale[1], 2 * (y * z - w * x) * scale[2])
    lo, hi = acc['min'], acc['max']
    # The box's lowest corner: each axis at whichever end lowers y.
    return sum(r * (hi[k] if r < 0 else lo[k]) for k, r in enumerate(row))


images = set()


def build():
    def uri(base):
        images.add(src_image(base))
        return f'tex/{MAP}.jpg'
    b = Builder(uri, colour_only=True)
    for tool, (piece, turn) in TOOLS.items():
        global current
        current = Source(os.path.join(PROPS, piece + '.gltf'))
        b.import_scene(current, tool, drop_attr=DROP)
        top = b.json['nodes'][b.json['scenes'][0]['nodes'][-1]]
        half = math.radians(turn) / 2
        top['rotation'] = [0, math.sin(half), 0, math.cos(half)]
        top['translation'] = [0, -(lowest_y(current) + GRIP), 0]
    b.write(os.path.join(OUT, 'tools.glb'))


def src_image(base):
    path = current.find(base)
    if not os.path.exists(path):
        path = path.replace('_png.png', '.png')
    return path


def textures():
    if len(images) != 1:
        raise SystemExit(f'expected the tools on one colour map, got {sorted(images)}')
    path = next(iter(images))
    for size in SIZES:
        folder = os.path.join(OUT, f'tex-{size}')
        os.makedirs(folder, exist_ok=True)
        subprocess.run(['magick', path, '-alpha', 'off', '-resize', f'{size}x{size}>', '-strip',
                        '-quality', '85', os.path.join(folder, f'{MAP}.jpg')], check=True)


build()
textures()
print('tools', ', '.join(TOOLS), 'on', os.path.basename(next(iter(images))))
