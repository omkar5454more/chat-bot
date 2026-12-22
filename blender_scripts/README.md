# 3D presenter (Blender + MPFB)

Makes the chatbot's realistic 3D presenter (`presenter.glb`) from free MakeHuman assets, with the face shapes the
website's 3D viewer drives (speech visemes, blinking, smile, eyebrows, eye glances).

## One-time setup (already done on this laptop)

1. Blender 5.3 (portable) in `D:\Tools\blender` (from blender.org). An empty `portable` folder next to `blender.exe`
   keeps its settings and add-ons on D:.
2. MPFB 2.0.18 add-on from extensions.blender.org:
   `blender -b --command extension install-file -r user_default -e add-on-mpfb-v2.0.18.zip`
3. Asset packs from MakeHuman (`makehuman_system_assets_cc0.zip`, `visemes01.zip`, `visemes02.zip`, `faceunits01.zip`)
   in `D:\Tools\mpfb-assets`, then: `blender -b --python install_packs.py`

## Build

    D:\Tools\blender\blender.exe -b --python blender_scripts\build.py

Takes ~2 minutes. Writes to `D:\Tools\avatar` (change `OUT` at the top): `presenter.glb`, `presenter.blend`, and
preview renders `preview_neutral.png`, `preview_aa.png`, `preview_blink_O.png`, `preview_body.png`.

Edit the look at the top of `build.py`: body (`MACRO`: gender 0 = woman, 1 = man; age; weight ...), skin texture and
tint, hairstyle and colour, eye colour, outfit colour (`CLOTH_COLOR`; `None` keeps the garment's printed texture).

Upload `presenter.glb` in admin, Avatar & voice, 3D character. Keep it under ~4.5 MB for the live (Vercel) site.

## What it does

1. Body from MakeHuman macros, baked.
2. Mixamo skeleton (bones renamed `mixamorig_Head` etc., as three.js drops `:`), with eyes, brows, lashes, teeth,
   tongue, hair and clothes weighted to it; arms lowered and made the rest pose.
3. Face shapes: MakeHuman targets on the body, copied to every part by re-fitting it at each shape.
4. Hidden geometry removed; simple glTF materials (tinted, resized textures; plain fabric from the garment's AO and
   normal maps); Draco-compressed GLB.

The website's viewer (`public/vrmview.js`) then gives MakeHuman parts physical materials (skin sheen and pores,
glossy eyes, alpha-tested hair, fabric sheen), portrait lighting, and on High quality soft shadows and ambient
occlusion. Quality: `?avatarQuality=low|medium|high` or `localStorage.avatarQuality`; phones default to low, and it
steps down by itself if frames get slow.

## Idle driving clip (for presenters made from a photo)

    D:\Tools\blender\blender.exe -b --python blender_scripts\idle_driver.py

Renders `idle_driver.mp4`: 10 s of the 3D presenter blinking at uneven times with small, slow head movements and the
mouth closed. It's served as `public/render/idle-driver.mp4`; the Kaggle notebook uses it with LivePortrait to make a
bot's avatar photo move the same way, then plays it forward and backward so it loops without a jump.
