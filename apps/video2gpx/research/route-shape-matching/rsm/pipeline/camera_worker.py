# SPDX-License-Identifier: AGPL-3.0-or-later
"""Optional standalone interpreter. Only plain arrays cross the process boundary."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import cv2
import numpy as np


class NoModel(Exception):
    """The recording has no reliable reconstruction here. Continue at the next window."""


def capture(root, job):
    # Select in presentation order, preserving the actual PTS of each retained
    # frame. Input seeking rebases the time stamps to the requested start.
    start, stop = job["span"]
    width, height = job["size"]
    filt = ("select='isnan(prev_selected_t)+gt(floor(t*4),floor(prev_selected_t*4))',"
            f"scale={width}:{height}:flags=lanczos,showinfo")
    command = [job["ffmpeg"], "-nostdin", "-loglevel", "info", "-threads", "5",
               "-ss", str(start), "-t", str(stop-start), "-i", job["video"],
               "-map", "0:v:0", "-an", "-vf", filt, "-fps_mode", "passthrough",
               "-pix_fmt", "bgr24", "-f", "rawvideo", "-"]
    fx, fy, cx, cy, *dist = job["camera"]
    K = np.array([[fx, 0., cx], [0., fy, cy], [0., 0., 1.]])
    maps = cv2.initUndistortRectifyMap(K, np.asarray(dist), None, K, (width, height), cv2.CV_32FC1)
    rgb = root/"rgb"
    rgb.mkdir(exist_ok=True)
    names = []
    size = width*height*3
    with tempfile.TemporaryFile() as log, subprocess.Popen(command, stdout=subprocess.PIPE, stderr=log) as proc:
        while buf := proc.stdout.read(size):
            if len(buf) != size:
                raise ValueError("Unvollständiges Videobild")
            image = cv2.remap(np.frombuffer(buf, np.uint8).reshape(height, width, 3), *maps, cv2.INTER_LINEAR)
            name = f"{len(names):05}.jpg"
            if not cv2.imwrite(str(rgb/name), image, [cv2.IMWRITE_JPEG_QUALITY, 96]):
                raise OSError("Bildspeicherung fehlgeschlagen")
            names.append(name)
        log.seek(0)
        lines = log.read().decode(errors="replace")
        times = [start+float(x) for x in re.findall(r"showinfo[^\n]*?\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:\s*([-.\de+]+)", lines)]
        if proc.wait() or len(times) != len(names) or np.any(np.diff(times) <= 0):
            raise ValueError("Unvollständige Videodaten oder Zeitstempel")
    if len(times) < 10:
        raise NoModel("Zu wenige Videobilder")
    return K, np.asarray(times), names


def reusable(root, names, previous):
    """Reuse a segmentation only when even the encoded pixels agree across seeks."""
    digests = [hashlib.sha256((root/"rgb"/n).read_bytes()).hexdigest() for n in names]
    matches = {}
    if previous and Path(previous).is_file():
        with np.load(previous) as block:
            if "digests" in block:
                matches = dict(zip(block["digests"], block["masks"]))
    return digests, matches


def segment(root, job, names, times):
    digests, cached = reusable(root, names, job.get("previous"))
    unique = {d: n for n, d in zip(names, digests) if d not in cached}
    folder = root/"masks"
    folder.mkdir(exist_ok=True)
    if unique:
        # PyCOLMAP and Torch can link incompatible OpenMP runtimes on macOS.
        subprocess.run([sys.executable, "-I", "-B", __file__, str(root)],
                       input=json.dumps(dict(names=list(unique.values()))), text=True, check=True)
        for digest, name in unique.items():
            cached[digest] = cv2.imread(str(folder/(name+".labels.png")), cv2.IMREAD_GRAYSCALE)
    masks = [cached[d] for d in digests]
    for name, mask in zip(names, masks):
        if mask is None:
            raise OSError("Bildklassen fehlen.")
        static = cv2.erode((mask < 11).astype(np.uint8), np.ones((5, 5), np.uint8))
        if not cv2.imwrite(str(folder/(name+".png")), cv2.resize(static*255, job["size"], interpolation=cv2.INTER_NEAREST)):
            raise OSError("Fahrzeugmaske konnte nicht gespeichert werden.")
    np.savez_compressed(root/"labels.npz", times=times, masks=masks, digests=digests, reused=len(names)-len(unique))


def landmarks(model, images):
    """Keep local XYZ and the registered image/point observations for later bundle adjustment."""
    index = {image.image_id: i for i, image in enumerate(images)}
    xyz, refs, uv = [], [], []
    for point in model.points3D.values():
        if point.error > 1.5 or point.track.length() < 3:
            continue
        for obs in point.track.elements:
            j = index[obs.image_id]
            refs.append((len(xyz), j))
            uv.append(images[j].point2D(obs.point2D_idx).xy.copy())
        xyz.append(point.xyz)
    return dict(local_xyz=np.asarray(xyz, np.float32), observations=np.asarray(refs, np.int32),
                pixels=np.asarray(uv, np.float32))


def reconstruct(root, job):
    import pycolmap as pc

    K, times, names = capture(root, job)
    reader = pc.ImageReaderOptions()
    segment(root, job, names, times)
    reader.mask_path = root/"masks"
    reader.camera_model = "PINHOLE"
    reader.camera_params = ",".join(map(str, job["camera"][:4]))
    extract = pc.FeatureExtractionOptions()
    extract.num_threads = 4
    extract.sift.first_octave = 0
    extract.sift.max_num_features = 2400
    match = pc.FeatureMatchingOptions()
    match.num_threads = 4
    pairs = pc.SequentialPairingOptions()
    pairs.overlap = 6
    pairs.loop_detection = False
    options = pc.IncrementalPipelineOptions()
    options.num_threads = 4
    options.random_seed = 42
    # Without a calibration the focal length comes from the route search, which
    # is up to ten percent short. Bundle adjustment may refine it, within limits.
    options.ba_refine_focal_length = bool(job.get("refine_focal"))
    options.ba_refine_extra_params = False
    options.min_model_size = 10
    options.ba_global_max_num_iterations = 35
    with tempfile.TemporaryDirectory(dir=root) as work:
        db = Path(work)/"features.db"
        pc.extract_features(db, root/"rgb", image_names=names, camera_mode=pc.CameraMode.SINGLE,
                            reader_options=reader, extraction_options=extract, device=pc.Device.cpu)
        pc.match_sequential(db, matching_options=match, pairing_options=pairs, device=pc.Device.cpu)
        # Incremental mapping includes local and global bundle adjustment.
        models = pc.incremental_mapping(db, root/"rgb", Path(work)/"sparse", options=options)
        if not models:
            # Dashcams often translate almost exactly along the optical axis.
            # Still require lateral parallax from features near the image edges.
            options.mapper.init_max_forward_motion = .9999
            options.mapper.init_min_tri_angle = 8.
            models = pc.incremental_mapping(db, root/"rgb", Path(work)/"retry", options=options)
        if not models:
            raise NoModel("Keine zusammenhängende Kamerabahn")
        model = max(models.values(), key=lambda m: m.num_reg_images())
        if options.ba_refine_focal_length:
            fx, fy, cx, cy = next(iter(model.cameras.values())).params[:4]
            ratio = np.sqrt(fx*fy)/np.sqrt(K[0, 0]*K[1, 1])
            if not .85 < ratio < 1.2:
                # Along a straight road the focal length is poorly constrained.
                options.ba_refine_focal_length = False
                models = pc.incremental_mapping(db, root/"rgb", Path(work)/"fixed", options=options)
                if not models:
                    raise NoModel("Keine zusammenhängende Kamerabahn")
                model = max(models.values(), key=lambda m: m.num_reg_images())
            else:
                K = np.array([[fx, 0., cx], [0., fy, cy], [0., 0., 1.]])
        images = sorted((i for i in model.images.values() if i.has_pose), key=lambda i: i.name)
        ids = np.asarray([int(Path(i.name).stem) for i in images])
        if sum(p.error <= 1.5 and p.track.length() >= 3 for p in model.points3D.values()) < 60 or len(ids) < 10:
            raise NoModel("Zu wenige stabile Merkmale")
        np.savez(root/"model.npz", times=times[ids], ids=ids, K=K, **landmarks(model, images),
                 C=[i.projection_center() for i in images],
                 R=[i.cam_from_world().rotation.matrix() for i in images])


def model_input():
    import torch
    import torch.nn.functional as F
    from transformers import SegformerForSemanticSegmentation

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    torch.set_num_threads(4)
    from huggingface_hub import hf_hub_download
    from transformers import SegformerConfig
    model = "nvidia/segformer-b2-finetuned-cityscapes-1024-1024"
    config = SegformerConfig.from_pretrained(model, local_files_only=True)
    # Older caches have the safe conversion in a separate snapshot.
    for revision in ("main", "refs/pr/3"):
        try:
            weights = hf_hub_download(model, "model.safetensors", revision=revision, local_files_only=True)
            break
        except FileNotFoundError:
            continue
    else:
        raise ValueError("Lokale SegFormer-Gewichte fehlen (model.safetensors).")
    segment = SegformerForSemanticSegmentation.from_pretrained(
        str(Path(weights).parent), config=config, local_files_only=True, use_safetensors=True).to(device).eval()
    mean = torch.tensor([.485, .456, .406], device=device)[None, :, None, None]
    std = torch.tensor([.229, .224, .225], device=device)[None, :, None, None]

    def resize(image, size):
        return F.interpolate(image, size=size, mode="bilinear", align_corners=False)

    def image_tensor(path):
        image = cv2.imread(str(path))
        rgb = torch.from_numpy(cv2.cvtColor(image, cv2.COLOR_BGR2RGB)).to(device)
        return (rgb.permute(2, 0, 1)[None].float()/255-mean)/std

    def labels(x):
        logits = segment(pixel_values=resize(x, (448, 800))).logits
        return resize(logits, (288, 512)).argmax(1)[0].byte().cpu().numpy()

    return device, image_tensor, labels, resize


def traffic_masks(root, names):
    """Exclude people and vehicles from SIFT too, even a car stopped ahead."""
    import torch
    _, image_tensor, labels, _ = model_input()
    folder = root/"masks"
    folder.mkdir(exist_ok=True)
    with torch.inference_mode():
        for name in names:
            mask = labels(image_tensor(root/"rgb"/name))
            if not cv2.imwrite(str(folder/(name+".labels.png")), mask):
                raise OSError("Bildklassen konnten nicht gespeichert werden.")


if __name__ == "__main__":
    cv2.setNumThreads(2)
    folder = Path(sys.argv[1])
    request = json.loads(sys.stdin.read())
    if "names" in request:
        traffic_masks(folder, request["names"])
    else:
        try:
            reconstruct(folder, request)
        except NoModel as error:
            print(error, file=sys.stderr)
            sys.exit(4)
