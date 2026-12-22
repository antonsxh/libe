"""
The landscape of the website (src/assets/landscape-*.webp): layered paper in the brand's colours.
The sky is libe's blue, the sun is the dot of the logo, and each quest colour is a hill with a
flag; a dashed route leads to all four. Day and night share one scene, in a wide and a tall cut.

    blender -b -P site/scripts/landscape.py -- /tmp/landscape    # all four, as PNG (Blender 4+)

Then save them as WebP (quality 86) in site/src/assets. Same seed, same picture.
"""

import math
import os
import random
import sys

import bpy


def lin(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def mix(a, b, t):
    pair = [(int(a[i : i + 2], 16), int(b[i : i + 2], 16)) for i in (1, 3, 5)]
    return "#%02x%02x%02x" % tuple(round(x + (y - x) * t) for x, y in pair)


def bell(x, c, w):
    return math.exp(-(((x - c) / w) ** 2))


QUESTS = {"red": "#ff4245", "orange": "#ff9230", "lime": "#b4e34a", "green": "#30d158"}
WHITE = "#f5f5f7"

# Outlines, back to front (x from -9 to 9, height from 0 to 10).
LAND = {
    "far2": lambda x: 2.35 + 0.8525 * bell(x, -3.2, 2.2) + 1.9 * bell(x, 9.2, 2.2)
    + 0.95 * bell(x, 4.6, 1.6) + 0.5 * bell(x, -8, 2) + 0.07 * math.sin(2.3 * x),
    "far": lambda x: 1.75 + 1.5 * bell(x, 0.6, 2.0) + 0.6 * bell(x, -5.9, 2.2)
    + 1.2 * bell(x, 8.9, 2) + 0.06 * math.sin(3.1 * x),
    "red": lambda x: 1.2 + 3.0 * bell(x, 7.2, 1.6) + 0.6 * bell(x, 4.6, 1.6) + 0.3 * bell(x, -4, 3),
    "orange": lambda x: 1.0 + 2.15 * bell(x, 2.5, 1.75) + 0.75 * bell(x, -6.4, 2.2)
    + 0.3 * bell(x, 9.5, 1.5),
    "lime": lambda x: 0.8 + 1.5 * bell(x, -3.6, 2.3) + 0.85 * bell(x, 5.9, 2.0),
    "green": lambda x: 0.42 + 0.75 * bell(x, -8.8, 2.3) + 0.72 * bell(x, 1.0, 2.6)
    + 0.5 * bell(x, 9.0, 1.9),
}

ROUTE = [
    (-10, 0.25), (-8.6, 0.55), (-7.0, 0.5), (-5.4, 0.95), (-4.4, 1.6), (-3.65, 2.12), (-2.6, 1.75),
    (-1.4, 1.0), (-0.1, 0.72), (1.0, 1.05), (1.9, 1.5), (2.0, 2.2), (2.5, 3.0), (3.3, 2.35),
    (4.3, 1.65), (5.4, 1.45), (6.3, 1.9), (6.5, 2.8), (7.2, 4.05),
]  # fmt: skip


def render(night, tall, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    rnd = random.Random(7)
    materials = {}
    glow = lambda v: v if night else 0

    def paper(color, emit=0):
        if (color, emit) in materials:
            return materials[color, emit]
        m = bpy.data.materials.new(color)
        m.use_nodes = True
        n, l = m.node_tree.nodes, m.node_tree.links
        b = n["Principled BSDF"]
        b.inputs["Base Color"].default_value = lin(color)
        b.inputs["Roughness"].default_value = 1
        b.inputs["Specular IOR Level"].default_value = 0
        b.inputs["Emission Color"].default_value = lin(color)
        b.inputs["Emission Strength"].default_value = emit
        grain = n.new("ShaderNodeTexNoise")
        grain.inputs["Scale"].default_value = 16
        grain.inputs["Detail"].default_value = 12
        grain.inputs["Roughness"].default_value = 0.8
        bump = n.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.55
        bump.inputs["Distance"].default_value = 0.03
        l.new(n.new("ShaderNodeTexCoord").outputs["Object"], grain.inputs["Vector"])
        l.new(grain.outputs["Fac"], bump.inputs["Height"])
        l.new(bump.outputs["Normal"], b.inputs["Normal"])
        materials[color, emit] = m
        return m

    def sheet(points, y, material, thick=0.03):
        curve = bpy.data.curves.new("sheet", "CURVE")
        curve.dimensions = "2D"
        curve.fill_mode = "BOTH"
        curve.extrude = thick
        curve.bevel_depth = 0.007
        curve.bevel_resolution = 1
        s = curve.splines.new("POLY")
        s.points.add(len(points) - 1)
        for p, (x, z) in zip(s.points, points):
            p.co = (x, z, 0, 1)
        s.use_cyclic_u = True
        curve.materials.append(material)
        o = bpy.data.objects.new("sheet", curve)
        o.rotation_euler = (math.pi / 2, 0, 0)
        o.location = (0, y, 0)
        scene.collection.objects.link(o)

    def disc(cx, cz, r, y, material, wobble=0.012, n=110):
        ph = rnd.random() * 6 if wobble is not None else 0  # stars throw no dice
        wobble = wobble or 0
        pts = []
        for i in range(n):
            a = 2 * math.pi * i / n
            q = r * (1 + wobble * math.sin(3 * a + ph) + wobble * 0.6 * math.sin(5 * a + 2 * ph))
            pts.append((cx + q * math.cos(a), cz + q * math.sin(a)))
        sheet(pts, y, material)

    # ── Sky: rings toward the sun (the moon at night) ──
    sx, sz, k = (6.1, 5.75, 0.6) if tall else (5.3, 5.7, 1)
    sky = (
        ["#000000", "#05080f", "#0b1326", "#142242", "#26406f"]
        if night
        else ["#0071e3", "#1a80ea", "#4a9ff5", "#8cc5fb", "#cfe7ff"]
    )
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 2.6, 5), rotation=(math.pi / 2, 0, 0))
    bpy.context.object.data.materials.append(paper(sky[0]))
    for i, r in enumerate([7.3, 4.4, 3.05, 1.95]):
        disc(sx, sz, r * k, 2.35 - i * 0.22, paper(sky[i + 1]))
    disc(sx, sz, 1.05 * k, 1.42, paper(WHITE, glow(0.45)), 0.006)
    if night:
        # Their own dice, so the hills are the day's; none where the page puts its words.
        dice = random.Random(11)
        for _ in range(150):
            x, z = dice.uniform(-8.8, 9.4), dice.uniform(4.2, 20 if tall else 9.8)
            words = 8.6 < z < 18.6 if tall else x < 1.2
            if math.hypot(x - sx, z - sz) > 2.2 * k and not words:
                disc(x, z, dice.choice([0.02, 0.028, 0.04]), 1.3, paper(WHITE, 1.2), None, 8)

    def cloud(cx, cz, size, y):
        shades = ("#1b2a4a", "#26385f") if night else ("#e6f2ff", "#ffffff")
        bumps = [(-1.5, 0.32), (-0.75, 0.62), (0.15, 0.85), (1.0, 0.55), (1.65, 0.28)]
        for j, (dx, dz, s) in enumerate([(0, 0, size), (0.45, -0.16, 0.72 * size)]):
            pts = []
            for i in range(64):
                x = -2 + 4 * i / 63
                top = [(r * r - (x - c) ** 2) ** 0.5 if abs(x - c) < r else 0 for c, r in bumps]
                pts.append((cx + dx + s * x, cz + dz + s * max(top)))
            sheet(pts, y - j * 0.12, paper(shades[j]))

    for c in [(3.0, 6.1, 0.42), (8.0, 7.7, 0.42)] if tall else [(1.5, 5.5, 0.5), (7.7, 8.0, 0.6)]:
        cloud(*c, 1.1)

    # ── Land: every hill is a stack of sheets, lighter toward the front ──
    dim = (lambda c: mix(c, "#050a18", 0.62)) if night else (lambda c: c)
    surface = []

    def hill(name, color, y, layers, drop):
        for j in range(layers):
            a, b = rnd.random() * 6, rnd.random() * 6

            def f(x, j=j, a=a, b=b):
                ripple = 0.07 * math.sin(1.5 * x + a) + 0.03 * math.sin(3.7 * x + b)
                return LAND[name](x) * (1 - drop * j) - 0.10 * j + (ripple if j else 0)

            shade = mix(color, "#000000", 0.17 - 0.17 * j / (layers - 1)) if layers > 1 else color
            surface.append((y - j * 0.13, f))
            xs = [-10 + i * 0.13 for i in range(155)]
            outline = [(x, f(x) + rnd.uniform(-0.006, 0.006)) for x in xs]
            sheet(outline + [(10.1, -1.5), (-10, -1.5)], y - j * 0.13, paper(dim(shade)))

    hill("far2", "#1c4c94" if night else "#2f86e8", 0.85, 1, 0)
    hill("far", "#0a55b4", 0.55, 2, 0.24)
    hill("red", QUESTS["red"], 0.1, 3, 0.2)
    hill("orange", QUESTS["orange"], -0.5, 3, 0.2)
    hill("lime", QUESTS["lime"], -1.1, 3, 0.2)
    hill("green", QUESTS["green"], -1.7, 2, 0.26)

    # ── Flags and the route to them ──
    for name, lo, hi, y, s in [
        ("red", 5, 9, 0.04, 0.8),
        ("orange", 0, 5, -0.56, 0.86),
        ("lime", -7, 0, -1.16, 0.92),
        ("green", -1, 3.4, -1.76, 0.98),
    ]:
        z, x = max((LAND[name](lo + (hi - lo) * i / 200), lo + (hi - lo) * i / 200) for i in range(201))
        z -= 0.12
        pole = [(x - 0.022, z), (x + 0.022, z), (x + 0.022, z + 1.12 * s), (x - 0.022, z + 1.12 * s)]
        sheet(pole, y, paper(WHITE, glow(0.3)), 0.018)
        flag = [(0, 1.1), (0.64, 1.06), (0.49, 0.85), (0.63, 0.62), (0, 0.65)]
        cloth = paper(QUESTS[name], glow(0.75))
        sheet([(x + a * s, z + b * s) for a, b in flag], y - 0.05, cloth, 0.014)

    curve = []
    for i in range(len(ROUTE) - 1):
        p = [ROUTE[max(i - 1, 0)], ROUTE[i], ROUTE[i + 1], ROUTE[min(i + 2, len(ROUTE) - 1)]]
        for j in range(24):  # Catmull-Rom
            t = j / 24
            curve.append(tuple(
                0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t
                + (3 * b - a - 3 * c + d) * t**3)
                for a, b, c, d in zip(*p)
            ))  # fmt: skip
    walked = 0
    for i in range(1, len(curve) - 1):
        (x0, z0), (x, z), (x1, z1) = curve[i - 1], curve[i], curve[i + 1]
        walked += math.hypot(x - x0, z - z0)
        if walked <= 0.27:
            continue
        walked = 0
        length = math.hypot(x1 - x0, z1 - z0) or 1
        ux, uz = (x1 - x0) / length * 0.075, (z1 - z0) / length * 0.075
        nx, nz = -uz * 0.36, ux * 0.36
        front = min([y for y, f in surface if f(x) > z] or [0.8])
        dash = [(-1, 1), (1, 1), (1, -1), (-1, -1)]
        corners = [(x + a * ux + b * nx, z + a * uz + b * nz) for a, b in dash]
        sheet(corners, front - 0.05, paper(WHITE, glow(0.35)), 0.008)

    for x, name, y, s, color in [
        (-8.5, "green", -1.95, 0.95, "#17803a"), (-7.95, "green", -2.0, 0.66, "#1f9a47"),
        (4.0, "green", -1.95, 0.8, "#17803a"), (4.5, "green", -2.0, 0.56, "#1f9a47"),
        (8.45, "green", -1.95, 0.9, "#17803a"), (-1.5, "lime", -1.45, 0.6, "#6fa522"),
        (-1.05, "lime", -1.5, 0.44, "#85bd2e"), (6.9, "lime", -1.45, 0.52, "#6fa522"),
    ]:  # fmt: skip
        z = LAND[name](x) - 0.1
        side = [(0.03, 0), (0.03, 0.2)]
        for a, b in [(0.34, 0.2), (0.27, 0.52), (0.18, 0.84)]:
            side += [(a, b), (a * 0.42, b + 0.33)]
        left = [(x - a * s, z + b * s) for a, b in side]
        right = [(x + a * s, z + b * s) for a, b in reversed(side)]
        sheet(left + [(x, z + 1.45 * s)] + right, y, paper(dim(color)), 0.018)

    # ── Camera and light: from below, so every sheet shades the one behind it ──
    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    cam.ortho_scale = 20 if tall else 18  # the longer side
    eye = bpy.data.objects.new("cam", cam)
    eye.location = (4.5, -20, 10) if tall else (0, -20, 5)
    eye.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(eye)
    scene.camera = eye
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy, sun.angle = (1.5, 0.16) if night else (2.35, 0.09)
    sun.color = (0.75, 0.85, 1) if night else (1, 0.985, 0.96)
    lamp = bpy.data.objects.new("sun", sun)
    lamp.rotation_euler = [math.radians(d) for d in ((118, 0, -30) if night else (103, 0, -13))]
    scene.collection.objects.link(lamp)
    world = bpy.data.worlds.new("world")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.82, 0.9, 1, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.35 if night else 0.46
    scene.world = world

    scene.view_settings.view_transform = "Standard"
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 3
    scene.render.resolution_x, scene.render.resolution_y = (1080, 2160) if tall else (2880, 1600)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    out = sys.argv[sys.argv.index("--") + 1]
    for night in (False, True):
        for tall in (False, True):
            name = f"landscape-{'night' if night else 'day'}{'-tall' if tall else ''}.png"
            render(night, tall, os.path.join(out, name))
