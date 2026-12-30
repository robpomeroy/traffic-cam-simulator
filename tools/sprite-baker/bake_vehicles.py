import json
import math
import os
import sys
import bpy
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    if len(argv) < 4:
        raise RuntimeError("Usage: blender --background --python bake_vehicles.py -- <glb_path> <out_dir> <vehicle_id> <width_m> [config_json]")
    width_m = float(argv[3])
    if not math.isfinite(width_m) or width_m <= 0:
        raise ValueError(f"width_m must be a positive finite number, got {argv[3]!r}")
    return {
        "glb_path": os.path.abspath(argv[0]),
        "out_dir": os.path.abspath(argv[1]),
        "vehicle_id": argv[2],
        "width_m": width_m,
        "config_path": os.path.abspath(argv[4]) if len(argv) > 4 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json"),
    }


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_overcast_lighting(scene, samples=48, denoise=True):
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = denoise
    scene.cycles.device = "CPU"

    # Prefer GPU if user enabled Cycles Render Devices in Preferences
    prefs = bpy.context.preferences.addons.get("cycles")
    if prefs:
        cprefs = prefs.preferences
        for dev_type in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                cprefs.compute_device_type = dev_type
                cprefs.get_devices()
                if any(d.use for d in cprefs.devices):
                    scene.cycles.device = "GPU"
                    break
            except Exception:
                pass

    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # Overcast UK daylight world
    world = bpy.data.worlds.new("OvercastUK")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.78, 0.81, 0.85, 1.0)
        bg.inputs[1].default_value = 1.15

    # Soft overhead key sun
    sun_data = bpy.data.lights.new(name="OvercastSun", type="SUN")
    sun_data.energy = 1.8
    sun_data.angle = math.radians(28)
    sun_obj = bpy.data.objects.new(name="OvercastSun", object_data=sun_data)
    scene.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (math.radians(38), math.radians(15), math.radians(25))


def compute_world_bbox(meshes):
    min_v = Vector((float("inf"), float("inf"), float("inf")))
    max_v = Vector((float("-inf"), float("-inf"), float("-inf")))
    for obj in meshes:
        for corner in obj.bound_box:
            wc = obj.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, wc.x)
            min_v.y = min(min_v.y, wc.y)
            min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x)
            max_v.y = max(max_v.y, wc.y)
            max_v.z = max(max_v.z, wc.z)
    return min_v, max_v


def import_and_normalise(glb_path, target_width_m):
    existing = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=glb_path)
    imported = [obj for obj in bpy.context.scene.objects if obj not in existing]
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes found in {glb_path}")

    root = bpy.data.objects.new("VehicleRoot", None)
    bpy.context.scene.collection.objects.link(root)
    # Parent ALL newly imported top-level nodes (including EMPTY wrappers), not just MESHes
    for obj in imported:
        if obj.parent is None:
            obj.parent = root

    bpy.context.view_layer.update()

    # Compute world bounding box
    min_v, max_v = compute_world_bbox(meshes)
    size = max_v - min_v
    # Normalise longest horizontal axis if needed: assume X=width, Y=length or vice-versa
    if size.x > size.y:
        # Rotate 90 deg so length runs along Y and width along X
        root.rotation_euler.z = math.radians(90)
        bpy.context.view_layer.update()
        min_v, max_v = compute_world_bbox(meshes)
        size = max_v - min_v

    scale_factor = target_width_m / max(0.1, size.x)
    root.scale = (scale_factor, scale_factor, scale_factor)
    bpy.context.view_layer.update()

    # Re-centre X=0, Y=0 and place bottom of tyres at Z=0
    min_v, max_v = compute_world_bbox(meshes)
    center_x = (min_v.x + max_v.x) * 0.5
    center_y = (min_v.y + max_v.y) * 0.5
    bottom_z = min_v.z
    root.location = (-center_x, -center_y, -bottom_z)
    bpy.context.view_layer.update()

    return compute_world_bbox(meshes)


def position_camera(cam_obj, target, distance_m, elev_deg, yaw_deg, focal_mm):
    cam_obj.data.lens = focal_mm
    elev = math.radians(elev_deg)
    yaw = math.radians(yaw_deg)

    # Front of car faces -Y in Blender (standard glTF +Z rotated)
    horiz = distance_m * math.cos(elev)
    z = target.z + distance_m * math.sin(elev)
    x = target.x + horiz * math.sin(yaw)
    y = target.y - horiz * math.cos(yaw)

    cam_obj.location = (x, y, z)
    direction = target - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def fit_camera_distance(scene, cam_obj, target, min_dist, elev_deg, yaw_deg, focal_mm, bbox_min, bbox_max, margin=0.06):
    corners = [
        Vector((x, y, z))
        for x in (bbox_min.x, bbox_max.x)
        for y in (bbox_min.y, bbox_max.y)
        for z in (bbox_min.z, bbox_max.z)
    ]
    dist = float(min_dist)
    for _ in range(12):
        position_camera(cam_obj, target, dist, elev_deg, yaw_deg, focal_mm)
        bpy.context.view_layer.update()
        fits = True
        for c in corners:
            co = world_to_camera_view(scene, cam_obj, c)
            if co.z <= 0.1 or co.x < margin or co.x > 1.0 - margin or co.y < margin or co.y > 1.0 - margin:
                fits = False
                break
        if fits:
            return dist
        dist *= 1.2
    print(f"[baker] WARNING: fit_camera_distance exhausted retries at {dist:.2f}m; model may still clip")
    return dist


def project_plate_quad(scene, cam_obj, bbox_min, bbox_max, direction, flip_180=False, plate_heights=None):
    # Project a standard 0.52m x 0.111m UK plate at bumper centre.
    # Keep the semantic direction's plate height (with optional per-vehicle override),
    # and flip bumper side & corner order when the camera orbits the opposite end (flip180Ids).
    plate_w = 0.52
    plate_h = 0.111
    effective_side = ("rear" if direction == "front" else "front") if flip_180 else direction
    y_bumper = bbox_min.y if effective_side == "front" else bbox_max.y
    height_key = "frontZ" if direction == "front" else "rearZ"
    default_z = 0.45 if direction == "front" else 0.62
    z_center = float(plate_heights.get(height_key, default_z)) if plate_heights else default_z

    corners_3d = [
        Vector((-plate_w / 2, y_bumper, z_center + plate_h / 2)),  # TL
        Vector((plate_w / 2, y_bumper, z_center + plate_h / 2)),   # TR
        Vector((plate_w / 2, y_bumper, z_center - plate_h / 2)),   # BR
        Vector((-plate_w / 2, y_bumper, z_center - plate_h / 2)),  # BL
    ]

    # Flip TL/TR order when viewing the +Y side so text reads left-to-right
    if effective_side == "rear":
        corners_3d = [corners_3d[1], corners_3d[0], corners_3d[3], corners_3d[2]]

    pts = []
    for p in corners_3d:
        co = world_to_camera_view(scene, cam_obj, p)
        pts.append([round(co.x, 4), round(1.0 - co.y, 4)])

    return {"tl": pts[0], "tr": pts[1], "br": pts[2], "bl": pts[3]}


def main():
    args = parse_args()
    with open(args["config_path"], "r", encoding="utf-8") as f:
        cfg = json.load(f)

    os.makedirs(args["out_dir"], exist_ok=True)
    clear_scene()
    scene = bpy.context.scene
    scene.render.resolution_x = cfg["resolution"][0]
    scene.render.resolution_y = cfg["resolution"][1]
    scene.render.resolution_percentage = 100

    setup_overcast_lighting(scene, cfg.get("cyclesSamples", 48), cfg.get("denoise", True))
    bbox_min, bbox_max = import_and_normalise(args["glb_path"], args["width_m"])

    cam_data = bpy.data.cameras.new("BakerCamera")
    cam_obj = bpy.data.objects.new("BakerCamera", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    target = Vector((0.0, 0.0, bbox_max.z * 0.45))
    clear_normals = args["vehicle_id"] in set(cfg.get("clearNormalsIds", []))
    if clear_normals:
        print(f"[baker] Clearing custom split normals for {args['vehicle_id']}")
        for obj in bpy.context.scene.objects:
            if obj.type == "MESH":
                bpy.ops.object.select_all(action="DESELECT")
                obj.select_set(True)
                bpy.context.view_layer.objects.active = obj
                try:
                    bpy.ops.mesh.customdata_custom_splitnormals_clear()
                except Exception as exc:
                    print(f"[baker] WARNING: could not clear split normals on {obj.name}: {exc}")
                for mat in obj.data.materials:
                    if mat and mat.use_nodes:
                        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
                        if bsdf and bsdf.inputs["Normal"].is_linked:
                            for lk in list(bsdf.inputs["Normal"].links):
                                mat.node_tree.links.remove(lk)

    flip_180 = args["vehicle_id"] in set(cfg.get("flip180Ids", []))
    if flip_180:
        print(f"[baker] Applying 180° orientation override for {args['vehicle_id']}")
    # Compute a single camera distance for all views of this vehicle so widthScale stays exact
    cam_dist = float(cfg["cameraDistanceM"])
    for view_name, view_cfg in cfg["views"].items():
        yaw_deg = float(view_cfg["yawDeg"])
        cam_yaw_deg = (yaw_deg + 180.0) % 360.0 if flip_180 else yaw_deg
        d = fit_camera_distance(
            scene,
            cam_obj,
            target,
            cfg["cameraDistanceM"],
            cfg["cameraElevationDeg"],
            cam_yaw_deg,
            cfg["focalLengthMm"],
            bbox_min,
            bbox_max,
        )
        if d > cam_dist:
            cam_dist = d
    print(f"[baker] Camera distance for {args['vehicle_id']}: {cam_dist:.2f}m (bbox Z max={bbox_max.z:.2f}m, Y span={bbox_max.y - bbox_min.y:.2f}m)")

    plate_heights = cfg.get("plateHeights", {}).get(args["vehicle_id"])
    meta = {"id": args["vehicle_id"], "widthMetres": args["width_m"], "flip180": flip_180, "cameraDistanceM": round(cam_dist, 2), "views": {}}

    for view_name, view_cfg in cfg["views"].items():
        direction = view_cfg.get("direction", "front" if view_name.startswith("front") else "rear")
        yaw_deg = float(view_cfg["yawDeg"])
        # Canonical yaw magnitude relative to straight-on (0° front, 180° rear).
        # Front uses +yaw (camera right of centreline) and rear uses 180 - yaw so the
        # same screen-left flank is visible for canonical right-side lanes.
        canonical_yaw = abs(yaw_deg - (0.0 if direction == "front" else 180.0))
        cam_yaw_deg = (yaw_deg + 180.0) % 360.0 if flip_180 else yaw_deg

        position_camera(
            cam_obj,
            target,
            cam_dist,
            cfg["cameraElevationDeg"],
            cam_yaw_deg,
            cfg["focalLengthMm"],
        )
        out_png = os.path.join(args["out_dir"], f"{args['vehicle_id']}-{view_name}-raw.png")
        scene.render.filepath = out_png
        bpy.ops.render.render(write_still=True)

        anchor_co = world_to_camera_view(scene, cam_obj, Vector((0.0, 0.0, 0.0)))
        meta["views"][view_name] = {
            "direction": direction,
            "yawDeg": yaw_deg,
            "canonicalYawDeg": round(canonical_yaw, 2),
            "anchorU": round(anchor_co.x, 4),
            "rawPng": out_png,
            "plateQuad": project_plate_quad(scene, cam_obj, bbox_min, bbox_max, direction, flip_180, plate_heights),
        }

    meta_path = os.path.join(args["out_dir"], f"{args['vehicle_id']}-meta.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"[baker] Wrote {meta_path}")


if __name__ == "__main__":
    main()
