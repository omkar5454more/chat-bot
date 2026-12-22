# 10 s "idle" driving clip for LivePortrait: blinks at uneven times, small head drift and nods, mouth closed.
import bpy, math, random
from mathutils import Vector
random.seed(7)
bpy.ops.wm.open_mainfile(filepath="D:/Tools/avatar/presenter.blend")
sc = bpy.context.scene; FPS, SECS = 25, 10; N = FPS * SECS
sc.render.fps = FPS; sc.frame_start, sc.frame_end = 1, N
rig = bpy.data.objects["PresenterRig"]
bn = next(n for n in ("mixamorig_Head", "mixamorig:Head") if n in rig.pose.bones)
nk = next(n for n in ("mixamorig_Neck", "mixamorig:Neck") if n in rig.pose.bones)
head = rig.matrix_world @ rig.data.bones[bn].head_local + Vector((0, 0, 0.06))
keys = [k for o in bpy.data.objects if o.type == "MESH" and o.data.shape_keys for k in o.data.shape_keys.key_blocks[1:]]
for k in keys: k.value = 0.0
blinks = [k for k in keys if k.name in ("eyeBlinkLeft", "eyeBlinkRight")]
# blinks: uneven gaps 1.6-4.2 s, each ~0.3 s (close fast, open slower)
t = 0.9
while t < SECS - 0.5:
    f = 1 + int(t * FPS)
    for k in blinks:
        for df, v in ((0, 0), (2, 1), (3, 1), (7, 0)): k.value = v; k.keyframe_insert("value", frame=f + df)
    t += random.uniform(1.6, 4.2)
# head: slow smooth drift (sum of slow sines), a couple of tiny nods; loops back to start
pb, pn = rig.pose.bones[bn], rig.pose.bones[nk]
for p in (pb, pn): p.rotation_mode = "XYZ"
for f in range(1, N + 1, 2):
    s = (f - 1) / N * 2 * math.pi
    pb.rotation_euler = (0.035 * math.sin(s * 2 + 0.4) + 0.02 * math.sin(s * 5), 0.05 * math.sin(s + 1.1), 0.02 * math.sin(s * 3 + 2))
    pn.rotation_euler = (0.01 * math.sin(s * 3), 0.02 * math.sin(s * 2 + 0.3), 0.0)
    pb.keyframe_insert("rotation_euler", frame=f); pn.keyframe_insert("rotation_euler", frame=f)
cam = bpy.data.objects.new("DCam", bpy.data.cameras.new("DCam")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 85; cam.location = (head.x, head.y - 1.1, head.z - 0.04); cam.rotation_euler = (math.radians(90), 0, 0)
for name, off, e, size in [("K", (-0.9, -1.3, 0.45), 260, 1.6), ("F", (1.1, -1.2, 0.05), 140, 1.8), ("H", (0, -0.6, 1.4), 60, 2.0)]:
    L = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA")); L.data.energy = e; L.data.size = size
    L.location = head + Vector(off); sc.collection.objects.link(L); L.rotation_euler = (L.location - head).to_track_quat("Z", "Y").to_euler()
w = bpy.data.worlds.new("W"); w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.75, 0.75, 1); sc.world = w
for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
    try: sc.render.engine = eng; break
    except Exception: pass
sc.render.resolution_x = sc.render.resolution_y = 512
sc.render.image_settings.media_type = "VIDEO" if hasattr(sc.render.image_settings, "media_type") else None
sc.render.image_settings.file_format = "FFMPEG"; sc.render.ffmpeg.format = "MPEG4"; sc.render.ffmpeg.codec = "H264"
sc.render.ffmpeg.constant_rate_factor = "HIGH"
sc.render.filepath = "D:/Tools/avatar/idle_driver.mp4"
bpy.ops.render.render(animation=True); print("[driver] done", sc.render.engine)
