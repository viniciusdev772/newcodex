# Blender from code, with no window

Seen on 2026-12-29: 5.3.1; 5.2 is the LTS. `blender --version` says what is installed. `pip install bpy==5.3.1` also works, only with Python 3.13.

```
blender --background --factory-startup --python-exit-code 1 --python make.py -- --out build/asset.glb
blender -b scene.blend -o //render/f_#### -E BLENDER_EEVEE -f 1
```
- Without `--python-exit-code`, a Python error ends with exit code 0. Arguments run in order: put it before `--python`, and `-o` after the file and before `-f`.
- EEVEE does not render in headless Windows systems, and needs graphics on the others: Cycles on the CPU with few samples is the safe choice.

## Template
Adapt it. It ran as is with `bpy` 5.3.1 on Linux, in 10 s; not tried on Windows.
```python
import argparse, math, os, sys
import bpy, bmesh
from mathutils import Vector

args = argparse.ArgumentParser()
args.add_argument('--out', required=True)
out = os.path.abspath(args.parse_args(sys.argv[sys.argv.index('--') + 1:]).out)
os.makedirs(os.path.dirname(out), exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def material(name, color, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    return m

def mesh(name, build, mat):
    me, bm = bpy.data.meshes.new(name), bmesh.new()
    build(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o

def ground(o, z=0.0):  # lowest corner of the box, after rotation and scale
    bpy.context.view_layer.update()
    o.location.z += z - min((o.matrix_world @ Vector(c)).z for c in o.bound_box)

crate = mesh('Crate', lambda bm: bmesh.ops.create_cube(bm, size=1.0), material('Wood', (0.45, 0.27, 0.12)))
bevel = crate.modifiers.new('Bevel', 'BEVEL')
bevel.width, bevel.segments = 0.04, 3
ground(crate)

for o in scene.objects: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True)

# Report and a sheet of views: front, side, top, three quarters
dg = bpy.context.evaluated_depsgraph_get()
pts = [o.matrix_world @ Vector(c) for o in scene.objects if o.type == 'MESH' for c in o.bound_box]
lo, hi = (Vector(f(p[i] for p in pts) for i in range(3)) for f in (min, max))
print('size', tuple(round(v, 3) for v in hi - lo), 'lowest', round(lo.z, 4), 'triangles',
      sum(len(o.evaluated_get(dg).to_mesh().loop_triangles) for o in scene.objects if o.type == 'MESH'))
mid, reach = (lo + hi) / 2, (hi - lo).length * 1.6
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
sun.data.energy, sun.rotation_euler = 3, (math.radians(50), 0, math.radians(30))
for o in (cam, sun): scene.collection.objects.link(o)
scene.camera, scene.render.engine = cam, 'CYCLES'
scene.cycles.samples = 16
scene.render.resolution_x = scene.render.resolution_y = 512
for name, way in {'front': (0, -1, 0), 'side': (1, 0, 0), 'top': (0, -0.001, 1), 'angle': (1, -1, 0.8)}.items():
    cam.location = mid + Vector(way).normalized() * reach
    cam.rotation_euler = (mid - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.splitext(out)[0] + f'_{name}.png'
    bpy.ops.render.render(write_still=True)
```
Look at every view, and at one with a plain grey material: colour hides bad shape. Then load the GLB in the game itself and look again.

## Export traps
- `export_apply` is off by default: without it, modifiers do not reach the file.
- Only what a Principled BSDF holds is exported. Procedural nodes are not: bake them to a texture or use plain colours. Normal maps are Non-Color; metal goes in blue and roughness in green.
- Curves and text must become meshes. Geometry Nodes instances may not go.
- Apply scale, origin at the feet, metres. Blender is Z up, and the exporter turns it to Y up.
- Prefer `bpy.data` and `bmesh` to `bpy.ops`, which depends on context.

## Changed names
- 5.0: `BLENDER_EEVEE_NEXT` is `BLENDER_EEVEE`; `scene.node_tree` is gone, use `scene.compositing_node_group`; `bgl` removed; set `media_type` before `file_format`.
- 5.2: a Geometry Nodes input is `modifier.properties.inputs.<id>.value`, not `modifier["Socket_2"]`.

One asset at a time, against its reference, after the grey boxes work.
