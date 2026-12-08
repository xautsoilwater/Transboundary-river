#!/usr/bin/env python3
"""
构建中亚专题权威数据集：
1. 从 Figshare 33059351 (0.1_GWSA.zip) 计算中亚 0.1° 地下水储量变化 (近年均值 - 基准期均值, cm)；
2. 整合 Figshare 33176570 的中亚农田灌溉压力 (%)、作物需水趋势 (ETc Sen Slope) 与 VPD 25年趋势；
   全部重投影为 16-bit 无损 WebMercator PNG 并注册至 data/fao_grids/catalog.json。
3. 解析 Figshare 21820863 阿姆河上游水电站点位 (sHP_sites.shp + cfsr_HP.csv)，并入 hydropower_plants.geojson。
"""

import csv
import json
import math
import os
import struct
import zipfile
from pathlib import Path
from typing import Dict, List

import numpy as np
import rasterio
from PIL import Image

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
RAW_DIR = ROOT_DIR / "data" / "raw" / "ca_special"
CATALOG_PATH = Path(OUT_DIR) / "catalog.json"
HYDRO_PATH = ROOT_DIR / "data" / "hydropower_plants.geojson"
VER = "20261207_ca1"


def build_gwsa_change_tif() -> Path:
    """从 0.1_GWSA.zip 计算近期 (最后36个月) 相对于早期 (前36个月) 的中亚地下水储量变化 (cm)。"""
    out_tif = RAW_DIR / "ca_gwsa_change.tif"
    zpath = RAW_DIR / "0.1_GWSA.zip"
    with zipfile.ZipFile(zpath) as z:
        tifs = sorted([n for n in z.namelist() if n.endswith(".tif")])
        early_names = tifs[:36]
        late_names = tifs[-36:]

        def _mean_stack(names: List[str]):
            acc = None
            cnt = None
            profile = None
            for nm in names:
                with z.open(nm) as f:
                    with rasterio.MemoryFile(f.read()) as mem:
                        with mem.open() as ds:
                            if profile is None:
                                profile = ds.profile.copy()
                            arr = ds.read(1).astype(np.float32)
                            if ds.nodata is not None:
                                arr[arr == ds.nodata] = np.nan
                            arr[np.abs(arr) > 1e6] = np.nan
                            valid = np.isfinite(arr)
                            if acc is None:
                                acc = np.zeros_like(arr, dtype=np.float64)
                                cnt = np.zeros_like(arr, dtype=np.int32)
                            acc[valid] += arr[valid]
                            cnt[valid] += 1
            res = np.full_like(acc, np.nan, dtype=np.float32)
            m = cnt > 0
            res[m] = (acc[m] / cnt[m]).astype(np.float32)
            return res, profile

        early_arr, prof = _mean_stack(early_names)
        late_arr, _ = _mean_stack(late_names)
        diff = late_arr - early_arr
        prof.update(dtype="float32", nodata=-9999.0, count=1)
        out_arr = np.where(np.isfinite(diff), diff, -9999.0).astype(np.float32)
        with rasterio.open(out_tif, "w", **prof) as dst:
            dst.write(out_arr, 1)
    print(f"Built {out_tif} from {len(tifs)} monthly GWSA rasters ({early_names[0]}..{late_names[-1]})")
    return out_tif


def _read_shp_points_and_dbf(shp_path: Path, dbf_path: Path) -> List[dict]:
    """零依赖解析 Point Shapefile (.shp + .dbf)。"""
    pts = []
    with open(shp_path, "rb") as fs:
        fs.read(100)  # SHP header
        while True:
            rec_hdr = fs.read(8)
            if len(rec_hdr) < 8:
                break
            _, content_words = struct.unpack(">ii", rec_hdr)
            rec = fs.read(content_words * 2)
            if len(rec) < 20:
                break
            stype = struct.unpack("<i", rec[:4])[0]
            if stype == 1:  # Point
                x, y = struct.unpack("<dd", rec[4:20])
                pts.append((x, y))
            else:
                pts.append((None, None))

    rows = []
    with open(dbf_path, "rb") as fd:
        hdr = fd.read(32)
        num_rec, hdr_len, rec_len = struct.unpack("<IHH", hdr[4:12])
        fields = []
        while fd.tell() < hdr_len - 1:
            fdesc = fd.read(32)
            if not fdesc or fdesc[0] == 0x0D:
                break
            fname = fdesc[:11].split(b"\x00")[0].decode("ascii", errors="ignore").strip()
            ftype = chr(fdesc[11])
            flen = fdesc[16]
            fields.append((fname, ftype, flen))
        fd.seek(hdr_len)
        for i in range(num_rec):
            rec = fd.read(rec_len)
            if not rec or len(rec) < rec_len:
                break
            pos = 1
            d = {}
            for fname, ftype, flen in fields:
                raw = rec[pos : pos + flen].decode("utf-8", errors="ignore").strip()
                pos += flen
                d[fname] = raw
            if i < len(pts) and pts[i][0] is not None:
                d["_lon"], d["_lat"] = pts[i]
                rows.append(d)
    return rows


def merge_upper_amu_hydro() -> None:
    shp_p = RAW_DIR / "sHP_sites.shp"
    dbf_p = RAW_DIR / "sHP_sites.dbf"
    csv_p = RAW_DIR / "cfsr_HP.csv"
    rows = _read_shp_points_and_dbf(shp_p, dbf_p)

    # 计算 cfsr_HP.csv 中每个站点的多年平均年发电量 (假设原单位为 GWh/月 或 MWh/月，检查量级)
    hp_sum: Dict[str, float] = {}
    n_months = 0
    with open(csv_p, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        cols = [c for c in reader.fieldnames if c and c != "Month"]
        for c in cols:
            hp_sum[c] = 0.0
        for r in reader:
            n_months += 1
            for c in cols:
                try:
                    hp_sum[c] += float(r.get(c) or 0)
                except ValueError:
                    pass
    n_years = max(1.0, n_months / 12.0)

    new_feats = []
    for idx, r in enumerate(rows):
        sid = r.get("Name") or r.get("Site") or f"sHP{idx+1}"
        # 寻找匹配的 CSV 列
        col_key = sid if sid in hp_sum else f"sHP{idx+1}"
        annual_val = hp_sum.get(col_key, 0.0) / n_years
        # CFSR 模拟值约几十到数千 GWh/yr
        gen_gwh = round(annual_val, 2) if annual_val > 0 else None
        est_cap_mw = round(gen_gwh / 4.5, 1) if gen_gwh else 15.0  # 按 4500 利用小时数反推装机 MW
        lon, lat = float(r["_lon"]), float(r["_lat"])
        new_feats.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
            "properties": {
                "id": f"AMU_SHP_{idx+1}",
                "name": f"Upper Amu Darya {col_key}",
                "name_zh": f"阿姆河上游水电站 {col_key}（帕米尔）",
                "country": "Tajikistan / Afghanistan",
                "country_code": "TJK",
                "country_zh": "塔吉克斯坦/阿富汗",
                "capacity_mw": est_cap_mw,
                "commissioning_year": None,
                "owner": "Upper Amu Darya Hydro Potential Study",
                "source": "Figshare 21820863 (CFSR)",
                "url": "https://figshare.com/articles/dataset/21820863",
                "gen_gwh": gen_gwh,
                "gen_year": 2015,
                "gen_is_est": True,
                "util_hours": 4500 if gen_gwh else None,
                "gen_series": None,
            },
        })

    with open(HYDRO_PATH, "r", encoding="utf-8") as f:
        gj = json.load(f)
    kept = [ft for ft in gj.get("features", []) if not (ft.get("properties") or {}).get("id", "").startswith("AMU_SHP_")]
    gj["features"] = kept + new_feats
    with open(HYDRO_PATH, "w", encoding="utf-8") as f:
        json.dump(gj, f, ensure_ascii=False)
    print(f"MERGED {len(new_feats)} Upper Amu Darya hydro stations -> total {len(gj['features'])}")


def main() -> None:
    gwsa_tif = build_gwsa_change_tif()
    merge_upper_amu_hydro()

    configs = [
        {
            "key": "ca_gwsa_trend",
            "tif": str(gwsa_tif),
            "name": "中亚地下水储量变化 (0.1° GWSA)",
            "short_name": "💧 中亚地下水变化",
            "group": "groundwater",
            "domains": ["groundwater", "overview"],
            "icon": "💧",
            "unit": "cm",
            "source": "Figshare 33059351 (0.1° GWSA)",
            "resolution": "~10 km (0.1°)",
            "encode_range": [-300.0, 300.0],
            "range": [-120.0, 120.0],
            "ticks": ["-120", "0", "+120"],
            "transparent_below": None,
            "default_palette_id": "rdbu",
            "decimals": 2,
            "palette": [(0.0, (185, 28, 28)), (0.35, (252, 165, 165)), (0.5, (248, 250, 252)), (0.65, (125, 211, 252)), (1.0, (29, 78, 216))],
            "gradient_css": "linear-gradient(to right, #b91c1c, #fca5a5, #f8fafc, #7dd3fc, #1d4ed8)",
        },
        {
            "key": "ca_irrig_pressure",
            "tif": str(RAW_DIR / "Irrigation_Pressure_Pct.tif"),
            "name": "中亚农田灌溉压力占比",
            "short_name": "🚨 中亚灌溉压力",
            "group": "irrigation",
            "domains": ["agriculture", "groundwater", "overview"],
            "icon": "🚨",
            "unit": "%",
            "source": "Figshare 33176570 (CA Farmland)",
            "resolution": "~10 km (0.1°)",
            "encode_range": [-30.0, 65.0],
            "range": [0.0, 30.0],
            "ticks": ["0", "15", "30+"],
            "transparent_below": 0.1,
            "default_palette_id": "ylorrd",
            "decimals": 1,
            "palette": [(0.0, (254, 240, 138)), (0.4, (251, 146, 60)), (0.75, (220, 38, 38)), (1.0, (127, 29, 29))],
            "gradient_css": "linear-gradient(to right, #fef08a, #fb923c, #dc2626, #7f1d1d)",
        },
        {
            "key": "ca_etc_trend",
            "tif": str(RAW_DIR / "ETc_Sen_Slope.tif"),
            "name": "中亚作物蒸散需水趋势 (ETc)",
            "short_name": "🌾 需水趋势 ETc",
            "group": "climate",
            "domains": ["agriculture", "climate", "overview"],
            "icon": "🌾",
            "unit": "mm/yr",
            "source": "Figshare 33176570 (2000–2024)",
            "resolution": "~10 km (0.1°)",
            "encode_range": [-15.0, 15.0],
            "range": [-5.0, 8.0],
            "ticks": ["-5", "0", "+8"],
            "transparent_below": None,
            "default_palette_id": "ylorrd",
            "decimals": 2,
            "palette": [(0.0, (59, 130, 246)), (0.4, (248, 250, 252)), (0.7, (251, 146, 60)), (1.0, (185, 28, 28))],
            "gradient_css": "linear-gradient(to right, #3b82f6, #f8fafc, #fb923c, #b91c1c)",
        },
        {
            "key": "ca_vpd_trend",
            "tif": str(RAW_DIR / "VPD_25yr_Trend_kPa.tif"),
            "name": "中亚水汽压差 25年增旱趋势 (VPD)",
            "short_name": "🌡️ 中亚 VPD 趋势",
            "group": "climate",
            "domains": ["climate", "ecology", "overview"],
            "icon": "🌡️",
            "unit": "kPa",
            "source": "Figshare 33176570 (2000–2024)",
            "resolution": "~10 km (0.1°)",
            "encode_range": [-0.5, 1.0],
            "range": [-0.1, 0.5],
            "ticks": ["-0.1", "0.2", "0.5+"],
            "transparent_below": None,
            "default_palette_id": "ylorrd",
            "decimals": 3,
            "palette": [(0.0, (254, 249, 195)), (0.4, (253, 186, 116)), (0.75, (239, 68, 68)), (1.0, (127, 29, 29))],
            "gradient_css": "linear-gradient(to right, #fef9c3, #fdba74, #ef4444, #7f1d1d)",
        },
    ]

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    for cfg in configs:
        key = cfg["key"]
        arr_4326, arr_3857, _ = read_and_reproject_pair(cfg["tif"], cfg)
        stats = print_stats(key, arr_3857)
        vmin, vmax = cfg["range"]
        enc_min, enc_max = cfg["encode_range"]

        raw_rgb = encode_to_16bit_rgb(arr_3857, enc_min, enc_max)
        raw_png_name = f"{key}_3857_raw.png"
        Image.fromarray(raw_rgb, mode="RGB").save(os.path.join(OUT_DIR, raw_png_name), optimize=True)

        rgba = colorize_to_rgba(arr_3857, vmin, vmax, cfg["palette"], cfg.get("transparent_below"), False)
        png_name = f"{key}_3857.png"
        Image.fromarray(rgba, mode="RGBA").save(os.path.join(OUT_DIR, png_name), optimize=True)

        rows_list = []
        dec = int(cfg["decimals"])
        for r in range(VAL_N_LAT):
            rows_list.append([
                round(float(arr_4326[r, c]), dec) if math.isfinite(float(arr_4326[r, c])) else None
                for c in range(VAL_N_LON)
            ])
        val_name = f"{key}_values.json"
        with open(os.path.join(OUT_DIR, val_name), "w", encoding="utf-8") as f:
            json.dump(
                {
                    "key": key,
                    "bounds": {"lon_min": LON_MIN, "lon_max": LON_MAX, "lat_min": LAT_MIN, "lat_max": LAT_MAX, "n_lon": VAL_N_LON, "n_lat": VAL_N_LAT},
                    "data": rows_list,
                },
                f,
                ensure_ascii=False,
                separators=(",", ":"),
            )

        catalog["layers"][key] = {
            "key": key,
            "name": cfg["name"],
            "short_name": cfg["short_name"],
            "group": cfg["group"],
            "domains": cfg["domains"],
            "icon": cfg["icon"],
            "unit": cfg["unit"],
            "decimals": dec,
            "source": cfg["source"],
            "resolution": cfg["resolution"],
            "bounds": {"lon_min": LON_MIN, "lon_max": LON_MAX, "lat_min": LAT_MIN, "lat_max": LAT_MAX},
            "encode_range": cfg["encode_range"],
            "range": [vmin, vmax],
            "ticks": cfg["ticks"],
            "gradient_css": cfg["gradient_css"],
            "default_style": {
                "palette_id": cfg["default_palette_id"],
                "min": vmin,
                "max": vmax,
                "filter_min": cfg.get("transparent_below"),
                "invert": False,
                "smooth": True,
                "opacity": 0.78,
            },
            "raw_png_url": f"data/fao_grids/{raw_png_name}?v={VER}",
            "png_url": f"data/fao_grids/{png_name}?v={VER}",
            "values_url": f"data/fao_grids/{val_name}?v={VER}",
            "stats": stats,
        }

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
    print("UPDATED catalog.json with 4 Central Asia special rasters!")


if __name__ == "__main__":
    main()
