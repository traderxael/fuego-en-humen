"""
Optimize and normalize Hyper3D Rodin GLBs for Fuego en Humen using Blender 5.3.

Usage:
  blender -b -noaudio --factory-startup --python scripts/optimize_hero_glbs.py -- <trabuco_glb> <cannon_glb>

Outputs:
  assets/models/trabuco-qing.glb
  assets/models/cannon-bronze-humen.glb
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(ROOT_DIR, "assets", "models")


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def import_and_join(filepath, name):
    bpy.ops.import_scene.gltf(filepath=filepath)
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    empties = [o for o in bpy.data.objects if o.type != "MESH"]

    for m in meshes:
        m.data = m.data.copy()
        m.data.transform(m.matrix_world)
        m.parent = None
        m.matrix_world = Matrix.Identity(4)

    for e in empties:
        bpy.data.objects.remove(e, do_unlink=True)

    target = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for m in meshes:
            m.select_set(True)
        bpy.context.view_layer.objects.active = target
        bpy.ops.object.join()

    target.name = name
    return target


def decimate_object(obj, target_tris=5200):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    tri_count = sum(max(1, len(p.vertices) - 2) for p in eval_obj.data.polygons)
    if tri_count > target_tris:
        ratio = max(0.08, min(1.0, target_tris / float(tri_count)))
        mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
        mod.ratio = ratio
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    new_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(f"[{obj.name}] triangles: {tri_count} -> {new_tris}")


def resize_embedded_textures(max_size=1024):
    for img in bpy.data.images:
        w, h = img.size[0], img.size[1]
        if w > max_size or h > max_size:
            scale = max_size / float(max(w, h))
            nw = max(64, int(round(w * scale)))
            nh = max(64, int(round(h * scale)))
            img.scale(nw, nh)
            print(f"[Texture] resized {img.name}: {w}x{h} -> {nw}x{nh}")


def bbox_info(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    return {
        "min": Vector((min(xs), min(ys), min(zs))),
        "max": Vector((max(xs), max(ys), max(zs))),
        "size": Vector((max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))),
        "center": Vector(((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5)),
    }


def align_long_axis_to_plus_y(obj):
    # In Blender (+Z up), Three.js -Z corresponds to Blender +Y.
    info = bbox_info(obj)
    if info["size"].x > info["size"].y:
        obj.data.transform(Matrix.Rotation(math.pi * 0.5, 4, "Z"))
        bpy.context.view_layer.update()


def orient_trabuco_forward(obj):
    # Align long axis along Blender +Y; the curved stock hangs lower (-Z) at the rear (-Y)
    # while the barrel sits higher at the muzzle end (+Y).
    align_long_axis_to_plus_y(obj)
    verts = obj.data.vertices
    min_y_vals = [v.co.y for v in verts]
    mid_y = (min(min_y_vals) + max(min_y_vals)) * 0.5
    pos_half_min_z = min((v.co.z for v in verts if v.co.y >= mid_y), default=0.0)
    neg_half_min_z = min((v.co.z for v in verts if v.co.y < mid_y), default=0.0)
    # If +Y end hangs lower than -Y end, flip 180 deg around Z so stock is at -Y (Three.js +Z)
    if pos_half_min_z < neg_half_min_z:
        obj.data.transform(Matrix.Rotation(math.pi, 4, "Z"))
        bpy.context.view_layer.update()


def orient_cannon_forward(obj):
    # Align long axis along Blender +Y; the rear cascabel/breech is heavier/taller at rear or narrower at front.
    # For naval carriage cannon, the carriage box sits farther back (-Y) and barrel projects farther forward (+Y):
    # measure median Y of low vertices (carriage/wheels, z < 45% height) vs high vertices (barrel, z > 55% height).
    align_long_axis_to_plus_y(obj)
    info = bbox_info(obj)
    z_low = info["min"].z + info["size"].z * 0.40
    z_high = info["min"].z + info["size"].z * 0.58
    verts = obj.data.vertices
    low_y = [v.co.y for v in verts if v.co.z <= z_low]
    high_y = [v.co.y for v in verts if v.co.z >= z_high]
    avg_low = sum(low_y) / max(1, len(low_y))
    avg_high = sum(high_y) / max(1, len(high_y))
    # Barrel projects toward +Y (higher avg_high); if barrel points toward -Y, flip 180 deg.
    if avg_high < avg_low:
        obj.data.transform(Matrix.Rotation(math.pi, 4, "Z"))
        bpy.context.view_layer.update()


def normalize_transform(obj, target_length, ground_at_zero=True):
    info = bbox_info(obj)
    length = max(1e-4, info["size"].y)
    scale = target_length / length
    obj.data.transform(Matrix.Scale(scale, 4))
    bpy.context.view_layer.update()
    info = bbox_info(obj)
    dx = -info["center"].x
    dy = -info["center"].y
    dz = -info["min"].z if ground_at_zero else -info["center"].z
    obj.data.transform(Matrix.Translation(Vector((dx, dy, dz))))
    bpy.context.view_layer.update()


def export_glb(out_path):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
    )
    print(f"EXPORTED {out_path} ({os.path.getsize(out_path) / 1024.0:.1f} KB)")


def process_trabuco(in_path, out_path):
    reset_scene()
    obj = import_and_join(in_path, "TrabucoQing")
    decimate_object(obj, target_tris=4800)
    resize_embedded_textures(1024)
    orient_trabuco_forward(obj)
    # In viewmodel weapon bone, weapon center sits near grip/lock, barrel extends -Z (~0.92 m total length)
    normalize_transform(obj, target_length=0.92, ground_at_zero=False)
    # Shift slightly forward (-Z in glTF = +Y in Blender) so stock sits cleanly in right hand grip
    obj.data.transform(Matrix.Translation(Vector((0.0, 0.12, -0.02))))
    export_glb(out_path)


def process_cannon(in_path, out_path):
    reset_scene()
    obj = import_and_join(in_path, "CannonBronzeHumen")
    decimate_object(obj, target_tris=5600)
    resize_embedded_textures(1024)
    orient_cannon_forward(obj)
    normalize_transform(obj, target_length=2.25, ground_at_zero=True)
    export_glb(out_path)


def main():
    argv = sys.argv
    if "--" not in argv:
        raise RuntimeError("Pass <trabuco_glb> <cannon_glb> after --")
    args = argv[argv.index("--") + 1 :]
    if len(args) < 2:
        raise RuntimeError("Expected 2 GLB paths: trabuco_glb and cannon_glb")
    trabuco_in, cannon_in = args[0], args[1]
    process_trabuco(trabuco_in, os.path.join(OUT_DIR, "trabuco-qing.glb"))
    process_cannon(cannon_in, os.path.join(OUT_DIR, "cannon-bronze-humen.glb"))


if __name__ == "__main__":
    main()
