#!/usr/bin/env python3
"""
从 GFZ G3P v1.12 (10.5880/G3P.2024.001) 构建全球 0.5° 地下水储量变化 (GWSA, 2002–2023) 专题栅格：
- 计算近期 36 个月均值相对于早期 36 个月均值的净变化量 (cm)；
- 重投影为 16-bit 无损 WebMercator PNG 与预览图，并更新 data/fao_grids/catalog.json（替换原中亚 ca_gwsa_trend）。
"""

import json
import warnings
from pathlib import Path

import h5py
import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_origin

from fetch_fao_rasters import (
    LAT_MAX,
    LAT_MIN,
    LON_MAX,
    LON_MIN,
    OUT_DIR,
    VAL_N_LAT,
    VAL_N_LON,
    colorize_to_rgba,
    encode_to_16bit_rgb,
    print_stats,
    read_and_reproject_pair,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
NC_PATH = ROOT_DIR / "data" / "raw" / "global_gwsa" / "gwsa_g3p.nc"
TIF_PATH = ROOT_DIR / "data" / "raw" / "global_gwsa" / "global_gwsa_change.tif"
CATALOG_PATH = Path(OUT_DIR) / "catalog.json"
VER = "20261207_v26"


def build_global_gwsa_tif() -> Path:
    with h5py.File(NC_PATH, "r") as f:
        gw = f["gwsa"][:]  # (225, 360, 720), mm, lat: 89.75..-89.75, lon: -179.75..179.75
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        early = np.nanmean(gw[:36], axis=0)
        late = np.nanmean(gw[-36:], axis=0)
    diff_cm = ((late - early) / 10.0).astype(np.float32)

    out_arr = np.where(np.isfinite(diff_cm), diff_cm, -9999.0).astype(np.float32)
    transform = from_origin(-180.0, 90.0, 0.5, 0.5)
    TIF_PATH.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        TIF_PATH,
        "w",
        driver="GTiff",
        height=360,
        width=720,
        count=1,
        dtype="float32",
        crs="EPSG:4326",
        transform=transform,
        nodata=-9999.0,
    ) as dst:
        dst.write(out_arr, 1)
    print(f"Built {TIF_PATH} (shape={out_arr.shape}, valid={int(np.sum(np.isfinite(diff_cm)))})")
    return TIF_PATH


def main() -> None:
    build_global_gwsa_tif()
    key = "global_gwsa_trend"
    enc_min, enc_max = -120.0, 60.0
    disp_min, disp_max = -25.0, 25.0

    arr_3857, arr_4326, _ = read_and_reproject_pair(str(TIF_PATH), {"key": key, "valid_min": -300.0, "valid_max": 300.0})
    stats = print_stats(key, arr_3857)

    raw_rgb = encode_to_16bit_rgb(arr_3857, enc_min, enc_max)
    raw_name = f"{key}_3857_raw.png"
    Image.fromarray(raw_rgb, mode="RGB").save(Path(OUT_DIR) / raw_name, optimize=True)

    # rdbu palette: 亏损红 -> 白 -> 盈余蓝
    rdbu_stops = [
        (0.0, (185, 28, 28)),
        (0.25, (252, 165, 165)),
        (0.50, (248, 250, 252)),
        (0.75, (125, 211, 252)),
        (1.0, (29, 78, 216)),
    ]
    rgba = colorize_to_rgba(arr_3857, disp_min, disp_max, rdbu_stops)
    png_name = f"{key}_3857.png"
    Image.fromarray(rgba, mode="RGBA").save(Path(OUT_DIR) / png_name, optimize=True)

    val_list = [None if not np.isfinite(x) else round(float(x), 3) for x in arr_4326.ravel()]
    val_name = f"{key}_values.json"
    with open(Path(OUT_DIR) / val_name, "w", encoding="utf-8") as f:
        json.dump(
            {
                "key": key,
                "n_lon": VAL_N_LON,
                "n_lat": VAL_N_LAT,
                "lon_min": LON_MIN,
                "lon_max": LON_MAX,
                "lat_min": LAT_MIN,
                "lat_max": LAT_MAX,
                "values": val_list,
            },
            f,
            separators=(",", ":"),
        )

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    layers = catalog.get("layers", {})
    layers.pop("ca_gwsa_trend", None)

    new_entry = {
        "key": key,
        "name": "全球地下水储量变化 (0.5° G3P)",
        "short_name": "💧 全球地下水变化",
        "group": "groundwater",
        "domains": ["groundwater", "overview"],
        "icon": "💧",
        "unit": "cm",
        "decimals": 2,
        "source": "GFZ G3P v1.12 (2002–2023)",
        "resolution": "~55 km (0.5°)",
        "bounds": {"lon_min": LON_MIN, "lon_max": LON_MAX, "lat_min": LAT_MIN, "lat_max": LAT_MAX},
        "encode_range": [enc_min, enc_max],
        "range": [disp_min, disp_max],
        "ticks": ["-25", "0", "+25"],
        "gradient_css": "linear-gradient(to right, #b91c1c, #fca5a5, #f8fafc, #7dd3fc, #1d4ed8)",
        "default_style": {
            "palette_id": "rdbu",
            "min": disp_min,
            "max": disp_max,
            "filter_min": None,
            "invert": False,
            "smooth": True,
            "opacity": 0.78,
        },
        "raw_png_url": f"data/fao_grids/{raw_name}?v={VER}",
        "png_url": f"data/fao_grids/{png_name}?v={VER}",
        "values_url": f"data/fao_grids/{val_name}?v={VER}",
        "stats": stats,
    }

    # 将 global_gwsa_trend 放在 layers 靠前位置
    reordered = {key: new_entry}
    for k, v in layers.items():
        reordered[k] = v
    catalog["layers"] = reordered

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)

    # 清理旧的 ca_gwsa_trend 栅格文件
    for old_name in ["ca_gwsa_trend_3857_raw.png", "ca_gwsa_trend_3857.png", "ca_gwsa_trend_values.json"]:
        p = Path(OUT_DIR) / old_name
        if p.exists():
            p.unlink()
            print(f"Removed old file: {p}")

    print(f"Successfully updated catalog.json with {key}")


if __name__ == "__main__":
    main()
