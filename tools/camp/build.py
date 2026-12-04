"""Builds the castle camp's kit (public/models/camp/) from two Quaternius Source kits, read as data
only: the Medieval Village MegaKit's walls, windows, doors, roofs and fences and the Fantasy Props
MegaKit's workbench, cauldron, fire pit and the camp's other props. One GLB holds every piece as a
named node; the camp's layout (src/data/camp.ts) says where each goes, and the view merges them into
one mesh per material (and draws the repeats, like the palisade's stakes, as instances). Built the
way the siege castle's kit is (tools/castle/build.py), so the camp looks like the castles you attack:
colour maps only (normal, roughness and ORM maps dropped), the kits' extra UV sets and their mask
vertex colours dropped (the ones that tint kept), window glass dropped, and every colour map saved
at 1024, 512 and 256 px (tex-1024/, tex-512/, tex-256/) so each graphics tier picks its own sizes. The GLB points every image at
tex/<name>; the view sends each to the folder its tier asks for.
usage: python3 -I build.py <quaternius-source dir> <the game's public/models/camp dir>"""
import math, os, re, struct, subprocess, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'bench'))
from gltflib import Builder, Source  # noqa: E402

SOURCE, OUT = sys.argv[1:3]
VILLAGE = os.path.join(SOURCE, 'medieval-village-megakit/glTF')
PROPS = os.path.join(SOURCE, 'fantasy-props-megakit/Exports/glTF')

# Every piece the camp can use (src/data/camp.ts names them).
VILLAGE_PIECES = [
    # The huts' walls: planks (the carpenter's and the fletcher's), plaster (the alchemist's).
    'Wall_WoodWear_Straight', 'Wall_WoodWear_Door_Flat', 'Wall_WoodWear_Window_Wide_Flat',
    'Wall_Plaster_Straight', 'Wall_Plaster_Door_Round', 'Wall_Plaster_Window_Thin_Round',
    # The keep's, as the siege castle's keep.
    'Wall_UnevenBrick_Straight', 'Wall_UnevenBrick_Window_Thin_Round', 'Wall_UnevenBrick_Window_Wide_Round',
    'Wall_UnevenBrick_Door_Round',
    'Window_Wide_Flat1', 'Window_Thin_Round1', 'Window_Wide_Round1', 'Door_1_Flat', 'Door_4_Round',
    'Corner_Exterior_Wood', 'Corner_Exterior_Brick',
    'Roof_RoundTiles_4x4', 'Roof_RoundTiles_4x6', 'Roof_Front_Wood4', 'Roof_Front_Brick4',
    'Roof_Tower_RoundTiles', 'Roof_Wooden_2x1',
    'Prop_Chimney', 'Prop_WoodenFence_Single', 'Prop_Crate', 'Floor_WoodDark', 'Prop_Wagon',
]
PROP_PIECES = [
    'Workbench', 'Workbench_Vice', 'Cauldron', 'FirePit', 'Barrel', 'Crate_Wooden', 'Chest_Wood',
    'WeaponStand', 'Banner_1', 'Banner_Vertical_1', 'Table_Large', 'Dummy', 'Ladder', 'Bench',
    'Bucket_Wooden_1', 'Stool', 'Bag', 'Barrel_Holder',
    # The props pass (C1c-2b, Dec 2): what makes each station read as itself.
    'Barrel_Dark', 'Torch_Metal', 'CampfireTripod', 'Shelf_Small', 'Potion_1', 'Potion_2', 'Potion_3',
    'Potion_5', 'Potion_6', 'Potion_7', 'Bucket_Metal',
    'Pouch_Large', 'Parchment', 'Scroll_1', 'Shield_Wooden', 'Cage_Small', 'Rope_1',
    'FarmCrate_Carrot', 'Hoe_Steel',
]
SIZES = (1024, 512, 256)
# The kits' extra UV sets (shader masks) go. So do their vertex colours, which are masks too
# (three.js would tint the models with them), except on the materials they really colour: the
# props kit's *_Vertex materials (potions, carrots, bottles) and its banners' cloth, whose maps are
# grey and take their colour from the vertices (they came out grey without them).
DROP = lambda name: re.match(r'TEXCOORD_[1-9]', name) is not None
# Parts of a piece cut away: every triangle wholly inside a box round its upright (radius, from y, to
# y, in the piece's own metres) on that material. The tripod's own small kettle, lid and bail: the
# camp hangs the big cauldron there, and the kettle stood up through its brew.
CUT = {'CampfireTripod': ('MI_Trim_Metal', 0.32, 0.4, 0.95)}
TINTED = lambda material: material.endswith('_Vertex') or material == 'MI_Banner'

colour_maps = {}  # output name -> (source path, keeps its alpha)


def image_name(base, alpha):
    base = base.replace('_png.png', '.png')
    return base if alpha else re.sub(r'\.png$', '.jpg', base)


def source_image(src, uri):
    path = src.find(uri)
    if not os.path.exists(path):
        path = path.replace('_png.png', '.png')
    return path


def colour_only(builder, src):
    """Material copies with only their colour map; a masked one keeps its alpha."""
    def material(index):
        mat = src.json['materials'][index]
        name = mat['name']
        if name in builder.materials:
            return builder.materials[name]
        pbr = mat.get('pbrMetallicRoughness', {})
        out = {'name': name, 'doubleSided': mat.get('doubleSided', False),
               'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': 1}}
        for key in ('alphaMode', 'alphaCutoff'):
            if key in mat:
                out[key] = mat[key]
        if 'baseColorFactor' in pbr:
            out['pbrMetallicRoughness']['baseColorFactor'] = pbr['baseColorFactor']
        if 'baseColorTexture' in pbr:
            tex = src.json['textures'][pbr['baseColorTexture']['index']]
            uri = src.json['images'][tex['source']]['uri']
            alpha = mat.get('alphaMode') == 'MASK'
            colour_maps[image_name(os.path.basename(uri), alpha)] = (source_image(src, uri), alpha)
            out['pbrMetallicRoughness']['baseColorTexture'] = {'index': builder.texture(src, pbr['baseColorTexture']['index'])}
        builder.json['materials'].append(out)
        builder.materials[name] = len(builder.json['materials']) - 1
        return builder.materials[name]
    builder.material = lambda s, index: material(index)


def as_srgb(acc, data):
    """A tint's red, green and blue as the pack's engines use them: its own shaders multiply the map
    by the vertex colour read back as sRGB (Godot keeps vertex colours so), which three.js would
    otherwise take as linear, far darker (the potions' bottles came out black). Alpha as it is."""
    fmt, top = {5126: ('f', 1.0), 5123: ('H', 65535.0), 5121: ('B', 255.0)}[acc['componentType']]
    n = {'VEC3': 3, 'VEC4': 4}[acc['type']]
    values = list(struct.unpack(f'<{len(data) // struct.calcsize(fmt)}{fmt}', data))
    for i, value in enumerate(values):
        if i % n == 3:
            continue
        linear = value / top
        srgb = linear * 12.92 if linear <= 0.0031308 else 1.055 * linear ** (1 / 2.4) - 0.055
        values[i] = srgb * top if fmt == 'f' else round(min(max(srgb, 0), 1) * top)
    return acc, bytearray(struct.pack(f'<{len(values)}{fmt}', *values))


def no_glass(src, prim):
    """Drops window glass (the windows stay open and dark), and vertex colours that aren't tints."""
    material = src.json['materials'][prim['material']].get('name', '') if 'material' in prim else ''
    if material == 'MI_WindowGlass':
        return None
    attrs = {k: src.accessor(v) for k, v in prim['attributes'].items()
             if not (k.startswith('COLOR_') and not TINTED(material))}
    for key in [k for k in attrs if k.startswith('COLOR_')]:
        attrs[key] = as_srgb(*attrs[key])
    return attrs, (src.accessor(prim['indices']) if 'indices' in prim else None)


def cut(src, prim, made, box):
    """`made` without the triangles wholly inside `box` (material, radius, from y, to y)."""
    material = src.json['materials'][prim['material']].get('name', '') if 'material' in prim else ''
    attrs, indices = made
    if material != box[0] or indices is None:
        return made
    _, radius, low, high = box
    acc, data = attrs['POSITION']
    points = list(struct.iter_unpack('<3f', data))
    inside = [math.hypot(x, z) < radius and low < y < high for x, y, z in points]
    iacc, idata = indices
    fmt = {5121: 'B', 5123: 'H', 5125: 'I'}[iacc['componentType']]
    tris = list(struct.unpack(f'<{iacc["count"]}{fmt}', idata))
    kept = [v for i in range(0, len(tris), 3) if not all(inside[t] for t in tris[i:i + 3])
            for v in tris[i:i + 3]]
    iacc = {k: v for k, v in iacc.items() if k not in ('min', 'max')}
    iacc['count'] = len(kept)
    return attrs, (iacc, bytearray(struct.pack(f'<{len(kept)}{fmt}', *kept)))


def kit():
    # (A material lists its image in colour_maps before its texture is made, so this knows.)
    def uri(base):
        alpha = colour_maps.get(image_name(base, True), (None, False))[1]
        return 'tex/' + image_name(base, alpha)
    b = Builder(uri)
    for folder, names in ((VILLAGE, VILLAGE_PIECES), (PROPS, PROP_PIECES)):
        for name in names:
            src = Source(os.path.join(folder, name + '.gltf'))
            colour_only(b, src)
            box = CUT.get(name)
            def keep(src, prim, box=box):
                made = no_glass(src, prim)
                return cut(src, prim, made, box) if made and box else made
            b.import_scene(src, name, drop_attr=DROP, prim_filter=keep)
    b.write(os.path.join(OUT, 'kit.glb'))


def textures():
    for size in SIZES:
        folder = os.path.join(OUT, f'tex-{size}')
        os.makedirs(folder, exist_ok=True)
        for name, (path, alpha) in sorted(colour_maps.items()):
            args = ['magick', path]
            if not alpha:
                args += ['-alpha', 'off']
            args += ['-resize', f'{size}x{size}>', '-strip']
            if not alpha:
                args += ['-quality', '85']
            subprocess.run(args + [os.path.join(folder, name)], check=True)


os.makedirs(OUT, exist_ok=True)
kit()
textures()
print('pieces', len(VILLAGE_PIECES) + len(PROP_PIECES), 'colour maps', len(colour_maps))
for name in sorted(colour_maps):
    print(' ', name)
