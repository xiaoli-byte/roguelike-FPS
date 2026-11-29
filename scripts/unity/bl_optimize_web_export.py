from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
files = sorted((ROOT / "public" / "assets" / "unity-levels" / "meshes").glob("*.glb"))
for index, path in enumerate(files, 1):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", export_yup=True,
        export_animations=False, export_apply=False, export_image_format="AUTO",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    if index % 25 == 0 or index == len(files):
        print(f"Draco {index}/{len(files)}", flush=True)
