from __future__ import annotations

import io
from pathlib import Path

import numpy as np
from PIL import Image
from pygltflib import BufferView, GLTF2


SOURCE_GLB = Path(r"C:/Users/JIE/Downloads/magic3d_pbr_model_c096f5d0-e462-49fc-9290-471823d3025b.glb")
OUTPUT_GLB = SOURCE_GLB.with_name("magic3d_pbr_model_c096f5d0-e462-49fc-9290-471823d3025b-luxury-black.glb")
OUTPUT_TEXTURE = SOURCE_GLB.with_name("magic3d_pbr_model_c096f5d0-e462-49fc-9290-471823d3025b-luxury-black-basecolor.png")


def load_embedded_image(gltf: GLTF2, image_index: int) -> Image.Image:
    blob = gltf.binary_blob()
    image = gltf.images[image_index]
    buffer_view = gltf.bufferViews[image.bufferView]
    start = buffer_view.byteOffset or 0
    end = start + buffer_view.byteLength
    data = blob[start:end]
    return Image.open(io.BytesIO(data)).convert("RGB")


def create_luxury_black_texture(image: Image.Image) -> Image.Image:
    arr = np.asarray(image).astype(np.float32) / 255.0
    luminance = arr[..., 0] * 0.299 + arr[..., 1] * 0.587 + arr[..., 2] * 0.114

    dark_mask = luminance < 0.36
    light_mask = luminance > 0.72
    warm_mask = (arr[..., 0] > arr[..., 1] * 1.06) & (arr[..., 1] > arr[..., 2] * 0.95)
    gold_mask = warm_mask & (luminance > 0.38)
    green_mask = (arr[..., 1] > arr[..., 0] * 1.15) & (arr[..., 1] > arr[..., 2] * 1.1)
    blue_pattern_mask = (arr[..., 2] > arr[..., 0] * 1.08) & (arr[..., 2] > arr[..., 1] * 1.04)

    shadow = np.array([0.028, 0.03, 0.04], dtype=np.float32)
    fur_mid = np.array([0.09, 0.10, 0.125], dtype=np.float32)
    fur_soft = np.array([0.17, 0.18, 0.22], dtype=np.float32)
    cool_sheen = np.array([0.28, 0.29, 0.34], dtype=np.float32)
    gold_main = np.array([0.62, 0.49, 0.21], dtype=np.float32)
    gold_highlight = np.array([0.81, 0.69, 0.39], dtype=np.float32)
    eye_glow = np.array([0.76, 0.62, 0.24], dtype=np.float32)

    result = arr.copy()

    shadow_mix = np.clip((0.32 - luminance) / 0.32, 0.0, 1.0)[..., None]
    result = result * (1.0 - shadow_mix * 0.86) + shadow * (shadow_mix * 0.86)

    light_mix = np.clip((luminance - 0.45) / 0.55, 0.0, 1.0)[..., None]
    result = result * (1.0 - light_mix * 0.95) + fur_soft * (light_mix * 0.95)

    dark_mix = np.clip((0.40 - luminance) / 0.40, 0.0, 1.0)[..., None]
    result[dark_mask] = (
        result[dark_mask] * (1.0 - dark_mix[dark_mask] * 0.35)
        + fur_mid * (dark_mix[dark_mask] * 0.35)
    )

    cool_mix = np.clip((luminance - 0.18) / 0.42, 0.0, 1.0)[..., None]
    result[..., 2:3] = np.clip(result[..., 2:3] + cool_mix * 0.032, 0.0, 1.0)
    result[..., 1:2] = np.clip(result[..., 1:2] + cool_mix * 0.012, 0.0, 1.0)

    if np.any(gold_mask):
        gold_strength = np.clip((arr[..., 0] - arr[..., 2]) * 1.8 + luminance * 0.25, 0.0, 1.0)[..., None]
        gold_target = gold_main * (1.0 - gold_strength * 0.35) + gold_highlight * (gold_strength * 0.35)
        result[gold_mask] = gold_target[gold_mask]

    if np.any(blue_pattern_mask):
        pattern_strength = np.clip((arr[..., 2] - arr[..., 0]) * 1.8, 0.0, 1.0)[..., None]
        result[blue_pattern_mask] = (
            cool_sheen * (0.7 + pattern_strength[blue_pattern_mask] * 0.3)
        )

    if np.any(green_mask):
        green_strength = np.clip((arr[..., 1] - arr[..., 0]) * 1.6 + 0.2, 0.0, 1.0)[..., None]
        result[green_mask] = eye_glow * (0.72 + green_strength[green_mask] * 0.28)

    if np.any(light_mask):
        light_polish = np.clip((luminance - 0.72) / 0.28, 0.0, 1.0)[..., None]
        result[light_mask] = (
            result[light_mask] * (1.0 - light_polish[light_mask] * 0.4)
            + cool_sheen * (light_polish[light_mask] * 0.4)
        )

    result = np.clip(result, 0.0, 1.0)
    return Image.fromarray((result * 255.0).astype(np.uint8), mode="RGB")


def replace_basecolor_texture(gltf: GLTF2, texture_bytes: bytes) -> None:
    image = gltf.images[0]
    old_buffer_view_index = image.bufferView
    blob = bytearray(gltf.binary_blob())
    old_buffer_view = gltf.bufferViews[old_buffer_view_index]
    old_start = old_buffer_view.byteOffset or 0
    old_end = old_start + old_buffer_view.byteLength

    if old_end != len(blob[:old_end]):
        pass

    new_blob = blob[:old_start] + texture_bytes + blob[old_end:]
    delta = len(texture_bytes) - old_buffer_view.byteLength

    old_buffer_view.byteLength = len(texture_bytes)
    image.mimeType = "image/png"
    image.name = f"{image.name or 'basecolor'}_luxury_black"

    for idx, buffer_view in enumerate(gltf.bufferViews):
        if idx > old_buffer_view_index and buffer_view.byteOffset is not None:
            buffer_view.byteOffset += delta

    gltf.buffers[0].byteLength = len(new_blob)
    gltf.set_binary_blob(bytes(new_blob))


def tune_material(gltf: GLTF2) -> None:
    material = gltf.materials[0]
    pbr = material.pbrMetallicRoughness
    pbr.baseColorFactor = [0.95, 0.97, 1.0, 1.0]
    pbr.metallicFactor = 0.18
    pbr.roughnessFactor = 0.82
    material.emissiveFactor = [0.0, 0.0, 0.0]


def main() -> None:
    gltf = GLTF2().load_binary(str(SOURCE_GLB))
    basecolor = load_embedded_image(gltf, 0)
    recolored = create_luxury_black_texture(basecolor)
    recolored.save(OUTPUT_TEXTURE, format="PNG")

    buffer = io.BytesIO()
    recolored.save(buffer, format="PNG")
    replace_basecolor_texture(gltf, buffer.getvalue())
    tune_material(gltf)
    gltf.save_binary(str(OUTPUT_GLB))

    print(f"saved model: {OUTPUT_GLB}")
    print(f"saved texture: {OUTPUT_TEXTURE}")


if __name__ == "__main__":
    main()
