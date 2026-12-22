# Builds the 3D presenter for the chatbot with MPFB (MakeHuman for Blender) and exports presenter.glb.
# Run:  blender -b --python build.py            (writes presenter.blend, presenter.glb, preview_*.png)
# The .glb has a Mixamo skeleton (head/neck/spine for the viewer's head moves) and shape keys named the way the
# chatbot's 3D viewer drives them: viseme_* (Oculus) for speech and ARKit face units (eyeBlinkLeft, mouthSmileLeft ...).
import bpy, bmesh, os, math
import numpy as np
from mathutils import Vector
from bl_ext.user_default.mpfb.services import HumanService, TargetService, LocationService, ClothesService
from bl_ext.user_default.mpfb.entities.clothes.mhclo import Mhclo

D = LocationService.get_user_data()
P = lambda *a: os.path.join(D, *a)
OUT = "D:/Tools/avatar"
TEX = OUT + "/tex"; os.makedirs(TEX, exist_ok=True)

# ---- look (edit these)
MACRO = {"gender": 0.0, "age": 0.5, "muscle": 0.45, "weight": 0.5, "proportions": 0.6, "height": 0.5, "cupsize": 0.5, "firmness": 0.5,
         "race": {"asian": 0.15, "caucasian": 0.5, "african": 0.35}}
SKIN = ("young_caucasian_female", (0.74, 0.57, 0.47))   # texture, and a tint multiplied in: warm medium-brown
HAIR = ("long01", (0.16, 0.11, 0.09))                    # near-black brown
PARTS = [("Eyes", "eyes/high-poly/high-poly.mhclo"), ("Eyebrows", "eyebrows/eyebrow001/eyebrow001.mhclo"),
         ("Eyelashes", "eyelashes/eyelashes01/eyelashes01.mhclo"), ("Teeth", "teeth/teeth_base/teeth_base.mhclo"),
         ("Tongue", "tongue/tongue01/tongue01.mhclo"), ("Hair", f"hair/{HAIR[0]}/{HAIR[0]}.mhclo"),
         ("Clothes", "clothes/female_elegantsuit01/female_elegantsuit01.mhclo")]
EYE_COLOR = "brown"
TEX_SIZE = 1024
ARM_DOWN = math.radians(38)   # how far the arms come down from MakeHuman's A-pose
# Shapes the viewer uses (others are skipped to keep the file small)
VISEMES = ["viseme_aa", "viseme_E", "viseme_I", "viseme_O", "viseme_U", "viseme_PP"]
FACEUNITS = ["eyeBlinkLeft", "eyeBlinkRight", "mouthSmileLeft", "mouthSmileRight",
             "browInnerUp", "browOuterUpLeft", "browOuterUpRight",                       # eyebrow emphasis while talking
             "eyeLookInLeft", "eyeLookInRight", "eyeLookOutLeft", "eyeLookOutRight",     # small eye glances (saccades)
             "eyeLookUpLeft", "eyeLookUpRight", "eyeLookDownLeft", "eyeLookDownRight"]
CLOTH_COLOR = (0.105, 0.135, 0.22)   # plain fabric outfit (deep navy); the suit's own fold shading and normal map stay
EYE_TEX = 512

def log(*a): print("[build]", *a, flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

# 1. body, with its macro shape baked in
body = HumanService.create_human(macro_detail_dict=MACRO)
TargetService.bake_targets(body)
if body.data.shape_keys: body.shape_key_clear()
body.name = "Presenter"
HumanService.set_character_skin(P("skins", SKIN[0], SKIN[0] + ".mhmat"), body, skin_type="MAKESKIN")

# 2. skeleton (Mixamo names: the viewer finds Head / Neck / Spine2), then the parts, weighted to it
rig = HumanService.add_builtin_rig(body, "mixamo")
rig.name = "PresenterRig"
parts = []
for kind, rel in PARTS:
    path = P(*rel.split("/"))
    o = HumanService.add_mhclo_asset(path, body, asset_type=kind, subdiv_levels=0, material_type="MAKESKIN", set_up_rigging=True)
    parts.append((kind, o, path))
    log("part", kind, o.name, len(o.data.vertices), [m.type for m in o.modifiers])

# 3. arms down, then make that the rest pose. The swing axis is the world Y axis (front-back), in the bone's space.
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
for side, sgn in (("Left", 1), ("Right", -1)):
    pb = rig.pose.bones["mixamorig:%sArm" % side]
    axis_world = Vector((0, 1, 0))
    axis_bone = (pb.bone.matrix_local.to_3x3().inverted() @ axis_world).normalized()
    from mathutils import Quaternion
    pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = Quaternion(axis_bone, ARM_DOWN * sgn)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()
for o in [body] + [p[1] for p in parts]:
    arm = next((m for m in o.modifiers if m.type == "ARMATURE"), None)
    if not arm: log("no armature on", o.name); continue
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_move_to_index(modifier=arm.name, index=0)
    bpy.ops.object.modifier_apply(modifier=arm.name)
    m = o.modifiers.new("Armature", "ARMATURE"); m.object = rig
    bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode="OBJECT")

# 4. face shapes on the body (MakeHuman targets), then the same shapes on every part by re-fitting it
names = []
for folder, group in (("visemes", VISEMES), ("faceunits", FACEUNITS)):
    for n in group:
        f = P("targets", folder, n + ".target")
        if os.path.exists(f): TargetService.load_target(body, f, weight=0.0, name=n); names.append(n)
        else: log("missing target", n)
log("body shapes", len(names))
keys = body.data.shape_keys.key_blocks
fits = {}
for kind, o, path in parts:
    mh = Mhclo(); mh.load(path); mh.clothes = o
    fits[o.name] = (o, mh, {})
def fit_all():
    for o, mh, _ in fits.values(): ClothesService.fit_clothes_to_human(o, body, mh, set_parent=False)
def coords(o):
    a = np.empty(len(o.data.vertices) * 3, dtype=np.float32); o.data.vertices.foreach_get("co", a); return a
for n in names:
    for k in keys: k.value = 0.0
    keys[n].value = 1.0
    fit_all()
    for o, mh, store in fits.values(): store[n] = coords(o)
for k in keys: k.value = 0.0
fit_all()
for o, mh, store in fits.values():
    base = coords(o)
    o.shape_key_add(name="Basis", from_mix=False)
    for n in names:
        if np.abs(store[n] - base).max() < 1e-6: continue       # this part doesn't move for this shape
        sk = o.shape_key_add(name=n, from_mix=False); sk.data.foreach_set("co", store[n])
    log("part shapes", o.name, len(o.data.shape_keys.key_blocks) - 1)

# 5. remove helper geometry and the skin hidden under clothes (keeps shape keys), drop mask modifiers
def keep_only_group(o, group, also_drop=None):
    gi = o.vertex_groups[group].index
    drop_gi = o.vertex_groups[also_drop].index if also_drop and also_drop in o.vertex_groups else None
    bm = bmesh.new(); bm.from_mesh(o.data); dl = bm.verts.layers.deform.verify()
    dead = [v for v in bm.verts if gi not in v[dl] or (drop_gi is not None and v[dl].get(drop_gi, 0) > 0.5)]
    bmesh.ops.delete(bm, geom=dead, context="VERTS"); bm.to_mesh(o.data); bm.free(); o.data.update()
masks = [m for m in body.modifiers if m.type == "MASK"]
log("masks", [(m.name, m.vertex_group, m.invert_vertex_group) for m in masks])
hidden = next((m.vertex_group for m in masks if m.vertex_group != "body" and m.invert_vertex_group), None)
keep_only_group(body, "body", hidden)
for m in masks: body.modifiers.remove(m)
log("body verts", len(body.data.vertices))

# 6. simple glTF-friendly materials: one texture (tinted, resized) into a Principled BSDF
_made = {}
def tinted(img, tint, name, alpha=False):
    if (img.name, tint, alpha) in _made: return _made[(img.name, tint, alpha)]   # one texture per image, shared by its materials
    if img.size[0] > TEX_SIZE: img.scale(TEX_SIZE, int(img.size[1] * TEX_SIZE / img.size[0]))
    px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32); img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    if tint: px[:, :3] *= np.array(tint, dtype=np.float32)
    new = bpy.data.images.new(name, img.size[0], img.size[1], alpha=True); new.pixels.foreach_set(px.ravel())
    new.filepath_raw = f"{TEX}/{name}." + ("png" if alpha else "jpg"); new.file_format = "PNG" if alpha else "JPEG"
    new.save(); new.reload(); _made[(img.name, tint, alpha)] = new; return new
SKIP = ("normal", "_nm", "rough", "spec", "bump", "sss", "trans", "ao")
def plain_fabric(imgs, name):
    # One colour, shaded by the garment's ambient-occlusion map (folds, seams) instead of its printed stripes
    ao = next((i for i in imgs if "_ao" in i.name.lower()), None)
    w = h = TEX_SIZE
    if ao:
        if ao.size[0] > TEX_SIZE: ao.scale(TEX_SIZE, int(ao.size[1] * TEX_SIZE / ao.size[0]))
        w, h = ao.size; a = np.empty(w * h * 4, dtype=np.float32); ao.pixels.foreach_get(a); occ = a.reshape(-1, 4)[:, 0]
    else: occ = np.ones(w * h, dtype=np.float32)
    shade = 0.45 + 0.55 * occ
    px = np.ones((w * h, 4), dtype=np.float32); px[:, :3] = np.outer(shade, CLOTH_COLOR)
    new = bpy.data.images.new(name, w, h); new.pixels.foreach_set(px.ravel())
    new.filepath_raw = f"{TEX}/{name}.jpg"; new.file_format = "JPEG"; new.save(); new.reload(); return new
def normal_of(imgs, name):
    n = next((i for i in imgs if "normal" in i.name.lower()), None)
    if not n: return None
    if n.size[0] > TEX_SIZE: n.scale(TEX_SIZE, int(n.size[1] * TEX_SIZE / n.size[0]))
    n.filepath_raw = f"{TEX}/{name}_n.png"; n.file_format = "PNG"; n.save(); n.reload(); n.colorspace_settings.name = "Non-Color"; return n
def simplify(o, tint=None, rough=0.6, eye=False, alpha=False, cloth=False):
    for slot in o.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes: continue
        imgs = [n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
        diff = next((i for i in imgs if "diffuse" in i.name.lower()), None) or next((i for i in imgs if not any(s in i.name.lower() for s in SKIP)), None)
        if eye:
            p = P("eyes", "materials", EYE_COLOR + "_eye.png")
            if os.path.exists(p): diff = bpy.data.images.load(p)
            if diff and diff.size[0] > EYE_TEX: diff.scale(EYE_TEX, EYE_TEX)
        nt = mat.node_tree; nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial"); bs = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bs.outputs[0], out.inputs[0]); bs.inputs["Roughness"].default_value = rough
        if cloth:
            nm = (o.name + "_" + mat.name).replace(".", "_")
            t = nt.nodes.new("ShaderNodeTexImage"); t.image = plain_fabric(imgs, nm); nt.links.new(t.outputs["Color"], bs.inputs["Base Color"])
            nimg = normal_of(imgs, nm)
            if nimg:
                tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = nimg; nmap = nt.nodes.new("ShaderNodeNormalMap")
                nt.links.new(tn.outputs["Color"], nmap.inputs["Color"]); nt.links.new(nmap.outputs["Normal"], bs.inputs["Normal"])
            log("material", o.name, mat.name, "plain fabric", bool(nimg)); continue
        if diff:
            t = nt.nodes.new("ShaderNodeTexImage"); t.image = tinted(diff, tint, (o.name + "_" + mat.name).replace(".", "_").replace(" ", "_"), alpha)
            nt.links.new(t.outputs["Color"], bs.inputs["Base Color"])
            if alpha:
                nt.links.new(t.outputs["Alpha"], bs.inputs["Alpha"])
                if hasattr(mat, "surface_render_method"): mat.surface_render_method = "BLENDED" if eye else "DITHERED"
        log("material", o.name, mat.name, diff.name if diff else "-", [i.name for i in imgs])
simplify(body, SKIN[1], 0.55)
for kind, o, _ in parts:
    simplify(o, HAIR[1] if kind in ("Hair", "Eyebrows") else None, 0.4 if kind in ("Eyes", "Teeth") else 0.7,
             eye=(kind == "Eyes"), alpha=kind in ("Hair", "Eyebrows", "Eyelashes", "Eyes"), cloth=(kind == "Clothes" and CLOTH_COLOR is not None))

bpy.ops.wm.save_as_mainfile(filepath=OUT + "/presenter.blend")

# three.js removes ':' from node names, so "mixamorig:Head" would arrive as "mixamorigHead"; use '_' instead
for b in rig.data.bones: b.name = b.name.replace(":", "_")

# 7. export
bpy.ops.object.select_all(action="DESELECT")
for o in [rig, body] + [p[1] for p in parts]: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT + "/presenter.glb", export_format="GLB", use_selection=True, export_morph=True,
                          export_morph_normal=False, export_skins=True, export_animations=False, export_apply=False,
                          export_image_format="AUTO", export_yup=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
log("glb MB", round(os.path.getsize(OUT + "/presenter.glb") / 1e6, 2))

# 8. preview renders
sc = bpy.context.scene
head = rig.matrix_world @ rig.data.bones["mixamorig_Head"].head_local
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam
def frame(lens, back, dz):
    cam.data.lens = lens; cam.location = (head.x, head.y - back, head.z + dz); cam.rotation_euler = (math.radians(90), 0, 0)
for name, off, e in [("Key", (-1.0, -1.6, 0.5), 300), ("Fill", (1.2, -1.4, 0.1), 120), ("Back", (0.3, 1.2, 0.6), 200)]:
    L = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA")); L.data.energy = e; L.data.size = 1.2
    L.location = head + Vector(off); sc.collection.objects.link(L)
    L.rotation_euler = (L.location - head).to_track_quat("Z", "Y").to_euler()
w = bpy.data.worlds.new("W"); w.use_nodes = True; bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.85, 0.86, 0.9, 1); bg.inputs[1].default_value = 0.5; sc.world = w
sc.render.engine = "CYCLES"; sc.cycles.samples = 24; sc.cycles.device = "CPU"
sc.render.resolution_x, sc.render.resolution_y = 480, 600
def shot(tag, vals):
    for o in [body] + [p[1] for p in parts]:
        if o.data.shape_keys:
            for k in o.data.shape_keys.key_blocks[1:]: k.value = vals.get(k.name, 0.0)
    sc.render.filepath = f"{OUT}/preview_{tag}.png"; bpy.ops.render.render(write_still=True); log("render", tag)
frame(85, 2.2, 0.0)
shot("neutral", {"mouthSmileLeft": 0.12, "mouthSmileRight": 0.12})
shot("aa", {"viseme_aa": 0.8})
shot("blink_O", {"eyeBlinkLeft": 1, "eyeBlinkRight": 1, "viseme_O": 0.8})
frame(35, 3.2, -0.45)
shot("body", {})
log("DONE")
