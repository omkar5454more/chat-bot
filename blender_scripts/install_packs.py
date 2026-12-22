import zipfile, sys
from bl_ext.user_default.mpfb.services import LocationService, AssetService
d = LocationService.get_user_data()
print("USER_DATA", d)
for z in ["makehuman_system_assets_cc0", "visemes01", "visemes02", "faceunits01"]:
    p = f"D:/Tools/mpfb-assets/{z}.zip"
    chk = AssetService.check_asset_pack_zip(p)
    print("CHECK", z, chk)
    with zipfile.ZipFile(p) as f: f.extractall(d)
AssetService.update_all_asset_lists()
print("DONE")
