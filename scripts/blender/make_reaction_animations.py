"""
Генератор матовых анимаций химических реакций для AR-учебника.

Запуск (Blender 4.x/5.x, фоновый режим):
    blender --background --factory-startup --python scripts/blender/make_reaction_animations.py -- --preview

Скрипт создаёт три сцены (образование воды, оксид магния, сульфид железа),
ключевыми кадрами анимирует атомы и связи, экспортирует GLB в public/models
и сохраняет исходные .blend в каталог blender/. Длительность — 5,5 с, 30 к/с.
В каждом GLB один анимационный клип "Reaction".

Координаты сцены: модель строится в плоскости экрана (в Blender это XZ,
в glTF после экспорта с +Y Up — XY), ось Z glTF направлена к камере.
Ширина маркера MindAR принята за 1, модель занимает ~0.7–1.2 единицы.
"""

import math
import os
import struct
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

# --------------------------------------------------------------------------- пути и параметры

PROJECT_DIR = Path(__file__).resolve().parents[2]
MODELS_DIR = PROJECT_DIR / "public" / "models"
BLEND_DIR = PROJECT_DIR / "blender"
PREVIEW_DIR = BLEND_DIR / "previews"
for directory in (MODELS_DIR, BLEND_DIR, PREVIEW_DIR):
    directory.mkdir(parents=True, exist_ok=True)

FPS = 30
DURATION = 5.5
FRAMES = int(round(FPS * DURATION))  # 165 кадров -> 5.5 c
SCALE = 0.84                          # глобальный масштаб модели относительно ширины маркера

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
RENDER_PREVIEWS = "--preview" in ARGS
ONLY = None
if "--only" in ARGS:
    ONLY = ARGS[ARGS.index("--only") + 1]

# --------------------------------------------------------------------------- цвета и материалы


def srgb_to_linear(channel):
    c = channel / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(hex_color):
    h = hex_color.lstrip("#")
    return (
        srgb_to_linear(int(h[0:2], 16)),
        srgb_to_linear(int(h[2:4], 16)),
        srgb_to_linear(int(h[4:6], 16)),
        1.0,
    )


ELEMENTS = {
    "H":  {"color": "#F2F1EA", "radius": 0.060},
    "O":  {"color": "#D9483F", "radius": 0.105},
    "Mg": {"color": "#A7B8B2", "radius": 0.100},
    "S":  {"color": "#E6B325", "radius": 0.096},
    "Fe": {"color": "#6F7782", "radius": 0.100},
}
BOND_COLOR = "#AEB6C0"
BOND_RADIUS = 0.018


def make_matte_material(name, hex_color, roughness=0.90, specular=0.35):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba(hex_color)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular
    return material


def make_sphere_mesh(name, material, segments=48, rings=24):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1.0)
    ob = bpy.context.active_object
    mesh = ob.data
    mesh.name = name
    bpy.data.objects.remove(ob, do_unlink=True)
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(material)
    return mesh


def make_cylinder_mesh(name, material, vertices=24):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices, radius=1.0, depth=1.0, end_fill_type="NOTHING"
    )
    ob = bpy.context.active_object
    mesh = ob.data
    mesh.name = name
    bpy.data.objects.remove(ob, do_unlink=True)
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(material)
    return mesh


# --------------------------------------------------------------------------- математика движения


def clamp01(value):
    return max(0.0, min(1.0, value))


def smooth(u):
    u = clamp01(u)
    return u * u * (3.0 - 2.0 * u)


def smoother(u):
    u = clamp01(u)
    return u * u * u * (u * (6.0 * u - 15.0) + 10.0)


def ease_value(kind, u):
    u = clamp01(u)
    if kind == "linear":
        return u
    if kind == "smooth":
        return smooth(u)
    if kind == "in":
        return u ** 3
    if kind == "out":
        return 1.0 - (1.0 - u) ** 3
    return smoother(u)


def sample_path(initial, segments, t):
    """Позиция в координатах дизайна (u — вправо, v — вверх, d — к камере)."""
    position = Vector(initial)
    for seg in segments:
        t0, t1 = seg["t0"], seg["t1"]
        if t <= t0:
            break
        target = Vector(seg["to"])
        if t >= t1:
            position = target
            continue
        u = (t - t0) / (t1 - t0)
        eased = ease_value(seg.get("ease", "smoother"), u)
        arc = Vector(seg.get("arc", (0.0, 0.0, 0.0)))
        position = position.lerp(target, eased) + arc * math.sin(math.pi * u)
        break
    return position


def sample_curve(keys, t):
    """Кусочно-плавная функция по ключам [(время, значение), ...]."""
    if t <= keys[0][0]:
        return keys[0][1]
    for (t0, v0), (t1, v1) in zip(keys, keys[1:]):
        if t <= t1:
            u = (t - t0) / (t1 - t0) if t1 > t0 else 1.0
            return v0 + (v1 - v0) * smooth(u)
    return keys[-1][1]


def global_bob(t):
    """Лёгкое «дыхание» всей сцены в плоскости экрана."""
    return 0.008 * math.sin(2.0 * math.pi * 0.32 * t) + 0.003 * math.sin(2.0 * math.pi * 0.53 * t + 0.7)


def design_to_blender(p):
    """(u, v, d) -> Blender (x, y, z). Вертикаль — Z, к камере — минус Y."""
    return Vector((p.x * SCALE, -p.z * SCALE, p.y * SCALE))


# --------------------------------------------------------------------------- сценарии реакций

WATER = {
    "name": "water",
    "atoms": {
        "O1": {"el": "O", "init": (-0.150, -0.030, 0.000),
               "segs": [{"t0": 0.30, "t1": 1.95, "to": (-0.240, 0.050, 0.000), "arc": (0.020, 0.160, 0.050)}]},
        "O2": {"el": "O", "init": (0.150, -0.030, 0.000),
               "segs": [{"t0": 0.30, "t1": 1.95, "to": (0.240, 0.050, 0.000), "arc": (-0.020, 0.160, 0.050)}]},
        "H1": {"el": "H", "init": (-0.670, 0.090, -0.010),
               "segs": [{"t0": 0.35, "t1": 2.75, "to": (-0.369, 0.2155, 0.000), "arc": (-0.100, 0.200, 0.065)}]},
        "H2": {"el": "H", "init": (-0.490, 0.110, 0.010),
               "segs": [{"t0": 0.35, "t1": 2.85, "to": (-0.111, 0.2155, 0.000), "arc": (-0.030, 0.260, 0.095)}]},
        "H3": {"el": "H", "init": (0.490, 0.110, 0.010),
               "segs": [{"t0": 0.35, "t1": 2.80, "to": (0.111, 0.2155, 0.000), "arc": (0.030, 0.260, 0.095)}]},
        "H4": {"el": "H", "init": (0.670, 0.090, -0.010),
               "segs": [{"t0": 0.35, "t1": 2.75, "to": (0.369, 0.2155, 0.000), "arc": (0.100, 0.200, 0.065)}]},
    },
    "bonds": [
        {"a": "O1", "b": "O2", "mode": "fade", "double": True, "radius": 0.013, "offset": 0.026,
         "keys": [(0.0, 1.0), (0.90, 1.0), (1.80, 0.0), (DURATION, 0.0)]},
        {"a": "H1", "b": "H2", "mode": "fade", "radius": BOND_RADIUS,
         "keys": [(0.0, 1.0), (1.05, 1.0), (1.85, 0.0), (DURATION, 0.0)]},
        {"a": "H3", "b": "H4", "mode": "fade", "radius": BOND_RADIUS,
         "keys": [(0.0, 1.0), (1.05, 1.0), (1.85, 0.0), (DURATION, 0.0)]},
        {"a": "O1", "b": "H1", "mode": "grow", "radius": BOND_RADIUS,
         "keys": [(0.0, 0.0), (1.95, 0.0), (2.85, 1.0), (DURATION, 1.0)]},
        {"a": "O1", "b": "H2", "mode": "grow", "radius": BOND_RADIUS,
         "keys": [(0.0, 0.0), (2.05, 0.0), (2.95, 1.0), (DURATION, 1.0)]},
        {"a": "O2", "b": "H3", "mode": "grow", "radius": BOND_RADIUS,
         "keys": [(0.0, 0.0), (2.00, 0.0), (2.90, 1.0), (DURATION, 1.0)]},
        {"a": "O2", "b": "H4", "mode": "grow", "radius": BOND_RADIUS,
         "keys": [(0.0, 0.0), (2.10, 0.0), (3.00, 1.0), (DURATION, 1.0)]},
    ],
    "pulse": lambda t: 1.0 + 0.035 * math.exp(-((t - 2.45) / 0.45) ** 2),
    "jitter": None,
    "preview_times": [0.15, 1.15, 1.85, 2.55, 4.60],
}

MAGNESIUM_OXIDE = {
    "name": "magnesium-oxide",
    "atoms": {
        "O1": {"el": "O", "init": (-0.150, 0.130, 0.010),
               "segs": [{"t0": 0.30, "t1": 1.85, "to": (-0.160, 0.040, 0.000), "arc": (0.000, 0.100, 0.045)}]},
        "O2": {"el": "O", "init": (0.150, 0.130, 0.010),
               "segs": [{"t0": 0.30, "t1": 1.85, "to": (0.160, 0.040, 0.000), "arc": (0.000, 0.100, 0.045)}]},
        "Mg1": {"el": "Mg", "init": (-0.620, -0.070, 0.000),
                "segs": [{"t0": 0.45, "t1": 2.55, "to": (-0.440, 0.040, 0.000), "arc": (-0.120, 0.180, 0.080)}]},
        "Mg2": {"el": "Mg", "init": (0.620, -0.070, 0.000),
                "segs": [{"t0": 0.45, "t1": 2.55, "to": (0.440, 0.040, 0.000), "arc": (0.120, 0.180, 0.080)}]},
    },
    "bonds": [
        {"a": "O1", "b": "O2", "mode": "fade", "double": True, "radius": 0.013, "offset": 0.026,
         "keys": [(0.0, 1.0), (0.85, 1.0), (1.75, 0.0), (DURATION, 0.0)]},
        {"a": "Mg1", "b": "O1", "mode": "grow", "radius": BOND_RADIUS,
         "keys": [(0.0, 0.0), (1.95, 0.0), (2.95, 1.0), (DURATION, 1.0)]},
        {"a": "O2", "b": "Mg2", "mode": "grow", "radius": BOND_RADIUS,
         "keys": [(0.0, 0.0), (2.05, 0.0), (3.05, 1.0), (DURATION, 1.0)]},
    ],
    "pulse": lambda t: 1.0 + 0.050 * math.exp(-((t - 2.45) / 0.50) ** 2),
    "jitter": None,
    "preview_times": [0.15, 1.20, 1.85, 2.60, 4.60],
}

IRON_SULFIDE = {
    "name": "iron-sulfide",
    "atoms": {
        "Fe1": {"el": "Fe", "init": (-0.600, 0.100, -0.010),
                "segs": [{"t0": 0.85, "t1": 2.60, "to": (-0.420, 0.040, 0.000), "arc": (-0.040, -0.120, 0.065)}]},
        "S1": {"el": "S", "init": (-0.240, -0.080, 0.020),
               "segs": [{"t0": 0.85, "t1": 2.55, "to": (-0.140, 0.040, 0.000), "arc": (-0.050, 0.100, 0.050)}]},
        "Fe2": {"el": "Fe", "init": (0.600, 0.100, -0.010),
                "segs": [{"t0": 0.85, "t1": 2.60, "to": (0.420, 0.040, 0.000), "arc": (0.040, -0.120, 0.065)}]},
        "S2": {"el": "S", "init": (0.240, -0.080, 0.020),
               "segs": [{"t0": 0.85, "t1": 2.55, "to": (0.140, 0.040, 0.000), "arc": (0.050, 0.100, 0.050)}]},
    },
    "bonds": [
        {"a": "Fe1", "b": "S1", "mode": "grow", "radius": BOND_RADIUS,
         "keys": [(0.0, 0.0), (1.95, 0.0), (2.95, 1.0), (DURATION, 1.0)]},
        {"a": "Fe2", "b": "S2", "mode": "grow", "radius": BOND_RADIUS,
         "keys": [(0.0, 0.0), (2.05, 0.0), (3.05, 1.0), (DURATION, 1.0)]},
    ],
    "pulse": lambda t: 1.0 + 0.045 * math.exp(-((t - 2.50) / 0.50) ** 2),
    "jitter": True,
    "preview_times": [0.20, 0.95, 1.70, 2.55, 4.60],
}

REACTIONS = [WATER, MAGNESIUM_OXIDE, IRON_SULFIDE]


def iron_jitter(t, index):
    """«Нагрев» смеси железа и серы: затухающие колебания до начала соединения."""
    envelope = smooth(t / 0.85) * (1.0 - smooth((t - 0.85) / 0.35))
    if envelope <= 0.0:
        return Vector((0.0, 0.0, 0.0))
    phase = index * 1.73
    amp = 0.023 * envelope
    du = amp * math.sin(2.0 * math.pi * 6.7 * t + phase)
    dv = amp * 0.85 * math.cos(2.0 * math.pi * 7.9 * t + phase * 1.4)
    dd = amp * 0.45 * math.sin(2.0 * math.pi * 5.3 * t + phase * 0.7)
    return Vector((du, dv, dd))


def atom_design_position(reaction, atom_name, index, t):
    atom = reaction["atoms"][atom_name]
    p = sample_path(atom["init"], atom["segs"], t)
    if reaction.get("jitter"):
        p += iron_jitter(t, index)
    p.y += global_bob(t)
    return p


# --------------------------------------------------------------------------- сборка сцены и экспорт


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.render.fps_base = 1.0
    scene.frame_start = 0
    scene.frame_end = FRAMES
    scene.frame_set(0)
    return scene


def build_reaction(reaction):
    scene = reset_scene()
    name = reaction["name"]

    mats = {"Bond": make_matte_material("BondMatte", BOND_COLOR)}
    for element, info in ELEMENTS.items():
        mats[element] = make_matte_material(f"Matte_{element}", info["color"])
    meshes = {"Bond": make_cylinder_mesh("BondMesh", mats["Bond"])}
    for element in ELEMENTS:
        meshes[element] = make_sphere_mesh(f"Sphere_{element}", mats[element])

    # --- атомы
    atoms = {}
    atom_items = list(reaction["atoms"].items())
    for index, (atom_name, spec) in enumerate(atom_items):
        element = spec["el"]
        ob = bpy.data.objects.new(atom_name, meshes[element])
        scene.collection.objects.link(ob)
        ob.rotation_mode = "XYZ"
        atoms[atom_name] = {
            "ob": ob,
            "el": element,
            "spec": spec,
            "radius": ELEMENTS[element]["radius"],
            "index": index,
        }

    # --- связи
    bonds = []
    for spec in reaction["bonds"]:
        count = 2 if spec.get("double") else 1
        for side in range(count):
            ob = bpy.data.objects.new(f"Bond_{spec['a']}_{spec['b']}_{side}", meshes["Bond"])
            scene.collection.objects.link(ob)
            ob.rotation_mode = "QUATERNION"
            bonds.append({
                "ob": ob,
                "spec": spec,
                "side": side if count == 2 else 0,
                "prev_q": None,
            })

    # --- покадровая анимация (30 к/с), затем экспорт в GLB
    pulse = reaction.get("pulse", lambda t: 1.0)
    for frame in range(0, FRAMES + 1):
        t = frame / FPS
        pulse_factor = pulse(t)
        positions = {}
        for atom_name, data in atoms.items():
            p = atom_design_position(reaction, atom_name, data["index"], t)
            positions[atom_name] = p
            radius = data["radius"] * SCALE * pulse_factor
            data["ob"].location = design_to_blender(p)
            data["ob"].scale = (radius, radius, radius)
            data["ob"].keyframe_insert("location", frame=frame)
            data["ob"].keyframe_insert("scale", frame=frame)

        for bond in bonds:
            spec = bond["spec"]
            ob = bond["ob"]
            a = positions[spec["a"]]
            b = positions[spec["b"]]
            strength = sample_curve(spec["keys"], t)
            if strength <= 0.0005:
                ob.location = (0.0, 0.0, 0.0)
                ob.rotation_quaternion = bond["prev_q"] or (1.0, 0.0, 0.0, 0.0)
                ob.scale = (0.0, 0.0, 0.0)
            else:
                pa = design_to_blender(a)
                pb = design_to_blender(b)
                direction = pb - pa
                distance = direction.length
                if distance < 1e-7:
                    ob.scale = (0.0, 0.0, 0.0)
                else:
                    dir_n = direction / distance
                    midpoint = (pa + pb) * 0.5
                    q = dir_n.to_track_quat("Z", "Y")
                    if bond["prev_q"] is not None and bond["prev_q"].dot(q) < 0.0:
                        q.negate()
                    bond["prev_q"] = q.copy()
                    radius = spec["radius"] * SCALE
                    if spec.get("double"):
                        perp = Vector((-dir_n.z, 0.0, dir_n.x))
                        if perp.length > 1e-5:
                            perp.normalize()
                        offset = spec.get("offset", 0.026) * SCALE
                        midpoint = midpoint + perp * (offset if bond["side"] == 0 else -offset)
                    if spec["mode"] == "fade":
                        z_scale = distance
                        xy_scale = radius * strength
                    else:  # grow
                        z_scale = distance * strength
                        xy_scale = radius
                    ob.location = midpoint
                    ob.rotation_quaternion = q
                    ob.scale = (xy_scale, xy_scale, max(z_scale, 1e-6))
            ob.keyframe_insert("location", frame=frame)
            ob.keyframe_insert("rotation_quaternion", frame=frame)
            ob.keyframe_insert("scale", frame=frame)

    # --- переносим действия в NLA-дорожки с общим именем "Reaction":
    # экспортёр объединит их в один анимационный клип.
    animated = [d["ob"] for d in atoms.values()] + [b["ob"] for b in bonds]
    for ob in animated:
        ad = ob.animation_data
        action = ad.action if ad else None
        if action is None:
            continue
        if ad.nla_tracks:
            for track in list(ad.nla_tracks):
                ad.nla_tracks.remove(track)
        track = ad.nla_tracks.new()
        track.name = "Reaction"
        strip = track.strips.new("Reaction", 0, action)
        strip.name = "Reaction"
        ad.action = None

    scene.frame_set(0)

    blend_path = BLEND_DIR / f"{name}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

    glb_path = MODELS_DIR / f"{name}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips_merged_animation_name="Reaction",
        export_frame_range=True,
        export_force_sampling=True,
        export_optimize_animation_size=False,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_apply=False,
    )

    info = inspect_glb(glb_path)
    print(f"[BUILD] {name}: {info}")

    if RENDER_PREVIEWS:
        setup_preview_rig(scene)
        render_preview_stills(scene, reaction)

    return glb_path, blend_path


def inspect_glb(path):
    """Краткая диагностика GLB: анимации, число каналов, длительность, размер."""
    data = Path(path).read_bytes()
    clen, _ctype = struct.unpack_from("<II", data, 12)
    js = json.loads(data[20:20 + clen].decode("utf-8"))
    animations = js.get("animations", [])
    result = {
        "size_kb": round(len(data) / 1024, 1),
        "nodes": len(js.get("nodes", [])),
        "meshes": len(js.get("meshes", [])),
        "animations": [],
    }
    for anim in animations:
        max_time = 0.0
        for sampler in anim["samplers"]:
            acc = js["accessors"][sampler["input"]]
            if acc.get("max"):
                max_time = max(max_time, float(acc["max"][0]))
        result["animations"].append({
            "name": anim.get("name"),
            "channels": len(anim.get("channels", [])),
            "duration": round(max_time, 3),
        })
    result["extensions_used"] = js.get("extensionsUsed", [])
    return result


# --------------------------------------------------------------------------- превью (не попадает в GLB)
# Превью-камера, свет и фон добавляются после экспорта и сохранения .blend,
# поэтому в GLB и в исходном .blend остаётся только анимированная модель.

PREVIEW_COLLECTION = "PreviewRig"


def look_at(ob, target):
    direction = Vector(target) - ob.location
    ob.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def setup_preview_rig(scene):
    scene.render.engine = "BLENDER_EEVEE"
    try:
        scene.eevee.taa_render_samples = 32
        scene.eevee.use_shadows = True
    except Exception:
        pass
    try:
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.look = "None"
    except Exception:
        pass

    rig = bpy.data.collections.new(PREVIEW_COLLECTION)
    scene.collection.children.link(rig)

    # Камера (ортографическая, вид спереди: смотрит вдоль +Y)
    cam_data = bpy.data.cameras.new("PreviewCamera")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 1.62 * SCALE
    cam = bpy.data.objects.new("PreviewCamera", cam_data)
    rig.objects.link(cam)
    cam.location = (0.0, -4.0, 0.05)
    cam.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    scene.camera = cam

    # Фон-плоскость (вертикальная, за молекулами)
    backdrop_mesh = bpy.data.meshes.new("PreviewBackdropMesh")
    size = 4.0
    verts = [(-size, 0, -size), (size, 0, -size), (size, 0, size), (-size, 0, size)]
    faces = [(0, 1, 2, 3)]
    backdrop_mesh.from_pydata(verts, [], faces)
    backdrop_mesh.update()
    backdrop_mat = bpy.data.materials.new("PreviewBackdrop")
    backdrop_mat.use_nodes = True
    bsdf = backdrop_mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba("#344A47")
    bsdf.inputs["Roughness"].default_value = 1.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.0
    backdrop_mesh.materials.append(backdrop_mat)
    backdrop = bpy.data.objects.new("PreviewBackdrop", backdrop_mesh)
    rig.objects.link(backdrop)
    backdrop.location = (0.0, 0.60, 0.0)

    def add_area(name, location, energy, size_, color):
        light_data = bpy.data.lights.new(name, "AREA")
        light_data.energy = energy
        light_data.shape = "DISK"
        light_data.size = size_
        light_data.color = color
        light_ob = bpy.data.objects.new(name, light_data)
        rig.objects.link(light_ob)
        light_ob.location = location
        look_at(light_ob, (0.0, 0.0, 0.05))

    add_area("PreviewKey", (-1.5, -2.6, 1.8), 75.0, 2.0, (1.0, 0.98, 0.95))
    add_area("PreviewFill", (1.8, -2.0, 0.2), 24.0, 2.6, (0.90, 0.95, 1.0))
    add_area("PreviewRim", (0.4, 0.15, 1.7), 42.0, 1.8, (1.0, 1.0, 1.0))

    world = bpy.data.worlds.new("PreviewWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = hex_to_rgba("#344A47")
    bg.inputs[1].default_value = 0.30
    scene.world = world

    scene.render.fps = FPS
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False


def render_preview_stills(scene, reaction):
    name = reaction["name"]
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    for index, t in enumerate(reaction["preview_times"], start=1):
        frame = int(round(t * FPS))
        scene.frame_set(frame)
        scene.render.filepath = str(PREVIEW_DIR / f"{name}_{index}_t{t:.2f}.png")
        bpy.ops.render.render(write_still=True)
        print(f"[PREVIEW] {name} frame {frame} (t={t:.2f}) saved")


# --------------------------------------------------------------------------- main


def main():
    print("Blender", bpy.app.version_string, "| args:", ARGS)
    for reaction in REACTIONS:
        if ONLY and reaction["name"] != ONLY:
            continue
        glb_path, blend_path = build_reaction(reaction)
        print(f"[DONE] {reaction['name']}: {glb_path} | {blend_path}")


if __name__ == "__main__":
    main()
