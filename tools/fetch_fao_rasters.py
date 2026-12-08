#!/usr/bin/env python3
"""
从联合国 FAO AQUAMAPS / AQUASTAT / Water / HWSD / GAEZ / GSOC / GDVI 官方公开直链拉取全球权威水土与农业网格数据，
核验坐标系与量纲缩放，重投影至全球全覆盖 (180°W–180°E, 60°S–80°N) Web Mercator (EPSG:3857)，
生成 16-bit 无损编码 RGB PNG、兼容静态 PNG 与 catalog.json。
"""

import json
import math
import os
import urllib.request
import zipfile
from typing import Dict, List, Optional, Tuple

import numpy as np
import rasterio
from PIL import Image
from rasterio.crs import CRS
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.warp import reproject, transform_bounds

# 允许 GDAL 通过 /vsicurl/ 高效读取具备内置金字塔的大型 COG/GeoTIFF (如 760MB GSOC)
os.environ.setdefault("GDAL_HTTP_UNSAFESSL", "YES")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif")
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(BASE_DIR, "data", "fao_raw")
OUT_DIR = os.path.join(BASE_DIR, "data", "fao_grids")
VERSION_TAG = "20261204_v4"

# 全球陆地全覆盖范围 (EPSG:4326)
LON_MIN, LON_MAX = -180.0, 180.0
LAT_MIN, LAT_MAX = -60.0, 80.0

# 悬停数值矩阵采样尺寸 (向后兼容)
VAL_N_LON = 720
VAL_N_LAT = 280

# Web Mercator 16-bit 无损编码高清渲染宽度
MERC_WIDTH = 2160


def lonlat_to_mercator(lon: float, lat: float) -> Tuple[float, float]:
    """将 WGS84 经纬度 (EPSG:4326) 精确转换为 Web Mercator (EPSG:3857) 米坐标。"""
    r_earth = 6378137.0
    x = r_earth * math.radians(lon)
    lat_rad = math.radians(lat)
    y = r_earth * math.log(math.tan(math.pi / 4.0 + lat_rad / 2.0))
    return x, y


X_MIN, Y_MIN = lonlat_to_mercator(LON_MIN, LAT_MIN)
X_MAX, Y_MAX = lonlat_to_mercator(LON_MAX, LAT_MAX)
MERC_HEIGHT = int(round(MERC_WIDTH * (Y_MAX - Y_MIN) / (X_MAX - X_MIN)))


# 14 套权威 UN FAO 全球网格数据源配置
DATASETS: List[Dict] = [
    {
        "key": "fao_gmia_pct",
        "name": "灌溉耕地占比 (GMIA v5)",
        "short_name": "🌾 灌溉占比",
        "group": "irrigation",
        "domains": ["agriculture", "overview"],
        "icon": "🌾",
        "unit": "%",
        "source": "UN FAO AQUAMAPS GMIA v5",
        "resolution": "~10 km (5 arc-min)",
        "url": "https://storage.googleapis.com/fao-maps-catalog-data/geonetwork/aquamaps/gmia_v5_aei_pct_asc.zip",
        "filename": "gmia_v5_aei_pct_asc.zip",
        "encode_range": [0.0, 100.0],
        "range": [0.0, 80.0],
        "ticks": ["0", "40", "80+"],
        "transparent_below": 0.5,
        "default_palette_id": "greens",
        "decimals": 1,
        "palette": [(0.0, (217, 249, 157)), (0.30, (74, 222, 128)), (0.65, (22, 163, 74)), (1.0, (20, 83, 45))],
        "gradient_css": "linear-gradient(to right, #d9f99d, #4ade80, #16a34a, #14532d)",
    },
    {
        "key": "fao_gw_irrig_pct",
        "name": "地下水灌溉占比 (AQUASTAT)",
        "short_name": "💧 地下水灌溉",
        "group": "irrigation",
        "domains": ["groundwater", "agriculture", "overview"],
        "icon": "💧",
        "unit": "%",
        "source": "UN FAO AQUASTAT (PIASG)",
        "resolution": "~8 km",
        "url": "https://storage.googleapis.com/fao-gismgr-aquastat-data/DATA/AQUASTAT/MAP/AQUASTAT.PIASG.tif",
        "filename": "AQUASTAT.PIASG.tif",
        "encode_range": [0.0, 100.0],
        "range": [0.0, 100.0],
        "ticks": ["0", "50", "100"],
        "transparent_below": 0.5,
        "default_palette_id": "blues_gw",
        "decimals": 1,
        "palette": [(0.0, (186, 230, 253)), (0.35, (56, 189, 248)), (0.70, (37, 99, 235)), (1.0, (67, 56, 202))],
        "gradient_css": "linear-gradient(to right, #bae6fd, #38bdf8, #2563eb, #4338ca)",
    },
    {
        "key": "fao_salinity_hwsd",
        "name": "土壤盐渍化限制等级 (HWSD v1.2)",
        "short_name": "🧂 土壤盐渍化",
        "group": "soil",
        "domains": ["agriculture", "ecology", "overview"],
        "icon": "🧂",
        "unit": "等级",
        "source": "UN FAO HWSD v1.2 (SQ5 Excess Salts)",
        "resolution": "~10 km",
        "url": "https://storage.googleapis.com/fao-maps-catalog-data/geonetwork/gsoc/SQ/sq5.tif",
        "filename": "sq5.tif",
        "valid_min": 1.0,
        "valid_max": 4.0,
        "resampling": "nearest",
        "encode_range": [0.0, 5.0],
        "range": [1.0, 4.0],
        "ticks": ["1(轻/无)", "2.5", "4(极重)"],
        "transparent_below": 1.1,
        "default_palette_id": "ylorrd",
        "decimals": 1,
        "palette": [(0.0, (255, 255, 178)), (0.30, (254, 204, 92)), (0.60, (253, 141, 60)), (0.85, (240, 59, 32)), (1.0, (189, 0, 38))],
        "gradient_css": "linear-gradient(to right, #ffffb2, #fecc5c, #fd8d3c, #f03b20, #bd0026)",
    },
    {
        "key": "fao_soil_ph",
        "name": "表层土壤酸碱度 pH (HWSD v1.2)",
        "short_name": "🧪 土壤酸碱度",
        "group": "soil",
        "domains": ["agriculture", "overview"],
        "icon": "🧪",
        "unit": "pH",
        "source": "UN FAO HWSD v1.2 (T_PH_H2O)",
        "resolution": "~5 km",
        "url": "https://storage.googleapis.com/fao-maps-catalog-data/geonetwork/gsoc/HWSD/T_PH_H2O.tif",
        "filename": "T_PH_H2O.tif",
        "valid_min": 2.0,
        "valid_max": 12.0,
        "encode_range": [2.0, 12.0],
        "range": [4.5, 9.0],
        "ticks": ["4.5", "6.8", "9.0"],
        "transparent_below": None,
        "default_palette_id": "spectral",
        "decimals": 1,
        "palette": [(0.0, (43, 131, 186)), (0.25, (171, 221, 164)), (0.50, (255, 255, 191)), (0.75, (253, 174, 97)), (1.0, (215, 25, 28))],
        "gradient_css": "linear-gradient(to right, #2b83ba, #abdda4, #ffffbf, #fdae61, #d7191c)",
    },
    {
        "key": "fao_cotton_yield",
        "name": "棉花潜在单产 (GAEZ v4)",
        "short_name": "🌿 棉花单产",
        "group": "crop",
        "domains": ["agriculture", "overview"],
        "icon": "🌿",
        "unit": "t/ha",
        "source": "UN FAO GAEZ v4 (ycHi_cot)",
        "resolution": "~9 km",
        "url": "https://s3.eu-west-1.amazonaws.com/data.gaezdev.aws.fao.org/res05/CRUTS32/Hist/8110H/ycHi_cot.tif",
        "filename": "ycHi_cot.tif",
        "valid_min": 0.0,
        "scale": 0.001,  # kg DW/ha -> t/ha
        "encode_range": [0.0, 2.5],
        "range": [0.0, 1.5],
        "ticks": ["0.0", "0.75", "1.5+"],
        "transparent_below": 0.02,
        "default_palette_id": "greens",
        "decimals": 2,
        "palette": [(0.0, (217, 249, 157)), (0.30, (74, 222, 128)), (0.65, (22, 163, 74)), (1.0, (20, 83, 45))],
        "gradient_css": "linear-gradient(to right, #d9f99d, #4ade80, #16a34a, #14532d)",
    },
    {
        "key": "fao_wheat_yield",
        "name": "小麦实际单产 (GAEZ v4, 2010)",
        "short_name": "🌾 小麦单产",
        "group": "crop",
        "domains": ["agriculture", "overview"],
        "icon": "🌾",
        "unit": "t/ha",
        "source": "UN FAO GAEZ v4 (whe_2010_yld)",
        "resolution": "~9 km",
        "url": "https://s3.eu-west-1.amazonaws.com/data.gaezdev.aws.fao.org/res06/T/2010/whe_2010_yld.tif",
        "filename": "whe_2010_yld.tif",
        "valid_min": 0.01,
        "encode_range": [0.0, 13.0],
        "range": [0.0, 8.0],
        "ticks": ["0", "4", "8+"],
        "transparent_below": 0.05,
        "default_palette_id": "greens",
        "decimals": 2,
        "palette": [(0.0, (217, 249, 157)), (0.30, (74, 222, 128)), (0.65, (22, 163, 74)), (1.0, (20, 83, 45))],
        "gradient_css": "linear-gradient(to right, #d9f99d, #4ade80, #16a34a, #14532d)",
    },
    {
        "key": "fao_water_stress",
        "name": "全球水资源压力指数 (SDG 6.4.2)",
        "short_name": "🚨 水资源压力",
        "group": "water",
        "domains": ["discharge", "wefe", "overview"],
        "icon": "🚨",
        "unit": "%",
        "source": "UN FAO GDVI / SDG 6.4.2 (LWS)",
        "resolution": "~5 km",
        "url": "https://storage.googleapis.com/fao-gismgr-gdvi-data/DATA/GDVI/MAP/GDVI.ENV-LWS.tif",
        "filename": "GDVI.ENV-LWS.tif",
        "valid_min": 0.0,
        "scale": 100.0,  # 0..1 -> 0..100%
        "encode_range": [0.0, 100.0],
        "range": [0.0, 100.0],
        "ticks": ["0", "50", "100"],
        "transparent_below": None,
        "default_palette_id": "ylorrd",
        "decimals": 1,
        "palette": [(0.0, (255, 255, 178)), (0.30, (254, 204, 92)), (0.60, (253, 141, 60)), (0.85, (240, 59, 32)), (1.0, (189, 0, 38))],
        "gradient_css": "linear-gradient(to right, #ffffb2, #fecc5c, #fd8d3c, #f03b20, #bd0026)",
    },
    {
        "key": "fao_gsoc",
        "name": "表层土壤有机碳储量 (GSOC v1.5)",
        "short_name": "🌱 土壤有机碳",
        "group": "ecology",
        "domains": ["ecology", "wefe", "overview"],
        "icon": "🌱",
        "unit": "t C/ha",
        "source": "UN FAO GSP GSOCmap v1.5 (0–30 cm)",
        "resolution": "~1 km (金字塔重采样)",
        "url": "https://storage.googleapis.com/fao-gismgr-gsocseq-data/DATA/GSOCSEQ/MAP/GSOCSEQ.GSOCMAP1-5-0.tif",
        "filename": "GSOCSEQ.GSOCMAP1-5-0.tif",
        "use_vsicurl_overview": True,
        "valid_min": 0.0,
        "encode_range": [0.0, 550.0],
        "range": [0.0, 150.0],
        "ticks": ["0", "75", "150+"],
        "transparent_below": None,
        "default_palette_id": "ylgnbu",
        "decimals": 1,
        "palette": [(0.0, (255, 255, 204)), (0.25, (161, 218, 180)), (0.50, (65, 182, 196)), (0.75, (44, 127, 184)), (1.0, (37, 52, 148))],
        "gradient_css": "linear-gradient(to right, #ffffcc, #a1dab4, #41b6c4, #2c7fb8, #253494)",
    },
    {
        "key": "fao_aeti",
        "name": "年均实际蒸散发 AETI (2018–2024)",
        "short_name": "☁️ 实际蒸散 AETI",
        "group": "climate",
        "domains": ["ecology", "climate", "overview"],
        "icon": "☁️",
        "unit": "mm/年",
        "source": "UN FAO Water / WaPOR (2018–2024)",
        "resolution": "~10 km",
        "url": "https://storage.googleapis.com/fao-gismgr-water-data/DATA/WATER/MAP/WATER.WS-AETI-YEARLY-AVG-G.tif",
        "filename": "WATER.WS-AETI-YEARLY-AVG-G.tif",
        "encode_range": [0.0, 2200.0],
        "range": [0.0, 1000.0],
        "ticks": ["0", "500", "1000+"],
        "transparent_below": None,
        "default_palette_id": "ylgnbu",
        "decimals": 1,
        "palette": [(0.0, (255, 255, 204)), (0.25, (161, 218, 180)), (0.50, (65, 182, 196)), (0.75, (44, 127, 184)), (1.0, (37, 52, 148))],
        "gradient_css": "linear-gradient(to right, #ffffcc, #a1dab4, #41b6c4, #2c7fb8, #253494)",
    },
    {
        "key": "fao_et0",
        "name": "多年平均潜在蒸散发 ET₀",
        "short_name": "☀️ 潜在蒸散 ET₀",
        "group": "climate",
        "domains": ["climate", "overview"],
        "icon": "☀️",
        "unit": "mm/年",
        "source": "UN FAO AQUASTAT (RET)",
        "resolution": "~20 km",
        "url": "https://storage.googleapis.com/fao-gismgr-aquastat-data/DATA/AQUASTAT/MAP/AQUASTAT.RET.tif",
        "filename": "AQUASTAT.RET.tif",
        "encode_range": [0.0, 3200.0],
        "range": [400.0, 2200.0],
        "ticks": ["400", "1300", "2200+"],
        "transparent_below": None,
        "default_palette_id": "ylorrd",
        "decimals": 0,
        "palette": [(0.0, (255, 255, 178)), (0.30, (254, 204, 92)), (0.60, (253, 141, 60)), (0.85, (240, 59, 32)), (1.0, (189, 0, 38))],
        "gradient_css": "linear-gradient(to right, #ffffb2, #fecc5c, #fd8d3c, #f03b20, #bd0026)",
    },
    {
        "key": "fao_precip",
        "name": "多年平均降水量 (CRU CL 2.0)",
        "short_name": "🌧️ 多年平均降水",
        "group": "climate",
        "domains": ["climate", "overview"],
        "icon": "🌧️",
        "unit": "mm/年",
        "source": "UN FAO AQUASTAT / CRU CL 2.0 (PREC)",
        "resolution": "~20 km",
        "url": "https://storage.googleapis.com/fao-gismgr-aquastat-data/DATA/AQUASTAT/MAP/AQUASTAT.PREC.tif",
        "filename": "AQUASTAT.PREC.tif",
        "encode_range": [0.0, 8000.0],
        "range": [0.0, 2500.0],
        "ticks": ["0", "1250", "2500+"],
        "transparent_below": None,
        "default_palette_id": "precip",
        "decimals": 1,
        "palette": [(0.0, (239, 243, 255)), (0.25, (189, 215, 231)), (0.50, (107, 174, 214)), (0.75, (49, 130, 189)), (1.0, (67, 56, 202))],
        "gradient_css": "linear-gradient(to right, #eff3ff, #bdd7e7, #6baed6, #3182bd, #4338ca)",
    },
    {
        "key": "fao_aridity",
        "name": "干旱指数 (Aridity Index, P/ET₀)",
        "short_name": "🏜️ 干旱指数",
        "group": "climate",
        "domains": ["ecology", "climate", "overview"],
        "icon": "🏜️",
        "unit": "P/ET₀",
        "source": "UN FAO AQUASTAT (ARDT)",
        "resolution": "~20 km",
        "url": "https://storage.googleapis.com/fao-gismgr-aquastat-data/DATA/AQUASTAT/MAP/AQUASTAT.ARDT.tif",
        "filename": "AQUASTAT.ARDT.tif",
        "encode_range": [0.0, 10.0],
        "range": [0.0, 1.5],
        "ticks": ["0.0", "0.75", "1.5+"],
        "transparent_below": None,
        "default_palette_id": "aridity",
        "decimals": 3,
        "palette": [(0.0, (153, 27, 27)), (0.20, (234, 88, 12)), (0.45, (250, 204, 21)), (0.75, (14, 165, 233)), (1.0, (3, 105, 161))],
        "gradient_css": "linear-gradient(to right, #991b1b, #ea580c, #facc15, #0ea5e9, #0369a1)",
    },
    {
        "key": "fao_temp_hist",
        "name": "历史多年平均气温 (1981–2010)",
        "short_name": "🌡️ 历史平均气温",
        "group": "climate",
        "domains": ["climate", "overview"],
        "icon": "🌡️",
        "unit": "°C",
        "source": "UN FAO GAEZ v4 (CRUTS32 1981–2010)",
        "resolution": "~9 km",
        "url": "https://s3.eu-west-1.amazonaws.com/data.gaezdev.aws.fao.org/res01/CRUTS32/Hist/tmp_CRUTS32_Hist_8110.tif",
        "filename": "tmp_CRUTS32_Hist_8110.tif",
        "valid_min": -60.0,
        "encode_range": [-35.0, 40.0],
        "range": [-15.0, 30.0],
        "ticks": ["-15", "7.5", "30+"],
        "transparent_below": None,
        "default_palette_id": "spectral",
        "default_invert": True,
        "decimals": 1,
        "palette": [(0.0, (215, 25, 28)), (0.25, (253, 174, 97)), (0.50, (255, 255, 191)), (0.75, (171, 221, 164)), (1.0, (43, 131, 186))],
        "gradient_css": "linear-gradient(to right, #2b83ba, #abdda4, #ffffbf, #fdae61, #d7191c)",
    },
    {
        "key": "fao_temp_2050",
        "name": "2050s 升温预测 (RCP 8.5)",
        "short_name": "🔥 2050s 气温预测",
        "group": "climate",
        "domains": ["climate", "overview"],
        "icon": "🔥",
        "unit": "°C",
        "source": "UN FAO GAEZ v4 (ENSEMBLE RCP8.5 2050s)",
        "resolution": "~9 km",
        "url": "https://s3.eu-west-1.amazonaws.com/data.gaezdev.aws.fao.org/res01/ENSEMBLE/rcp8p5/tmp_ENSEMBLE_rcp8p5_2050s.tif",
        "filename": "tmp_ENSEMBLE_rcp8p5_2050s.tif",
        "valid_min": -60.0,
        "encode_range": [-35.0, 45.0],
        "range": [-15.0, 32.0],
        "ticks": ["-15", "8.5", "32+"],
        "transparent_below": None,
        "default_palette_id": "spectral",
        "default_invert": True,
        "decimals": 1,
        "palette": [(0.0, (215, 25, 28)), (0.25, (253, 174, 97)), (0.50, (255, 255, 191)), (0.75, (171, 221, 164)), (1.0, (43, 131, 186))],
        "gradient_css": "linear-gradient(to right, #2b83ba, #abdda4, #ffffbf, #fdae61, #d7191c)",
    },
]


def download_file(url: str, dest_path: str) -> str:
    """下载官方文件（若本地已存在且 >10KB 则直接复用）。"""
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    if os.path.exists(dest_path) and os.path.getsize(dest_path) > 10240:
        print(f"  [复用缓存] {os.path.basename(dest_path)} ({os.path.getsize(dest_path)/1024/1024:.2f} MB)")
        return dest_path

    print(f"  [正在下载] {url} -> {os.path.basename(dest_path)}")
    req = urllib.request.Request(url, headers={"User-Agent": "WEFE-DSS-Platform/2.0"})
    tmp_path = dest_path + ".tmp"
    with urllib.request.urlopen(req, timeout=180) as resp, open(tmp_path, "wb") as f:
        while True:
            chunk = resp.read(131072)
            if not chunk:
                break
            f.write(chunk)
    os.replace(tmp_path, dest_path)
    print(f"  [下载完成] {os.path.getsize(dest_path)/1024/1024:.2f} MB")
    return dest_path


def resolve_raster_path(raw_path: str) -> str:
    """若为 zip 压缩包则解压出其中的 .asc 或 .tif 文件，返回可读栅格路径。"""
    if not raw_path.lower().endswith(".zip"):
        return raw_path

    extract_dir = os.path.join(RAW_DIR, os.path.splitext(os.path.basename(raw_path))[0])
    os.makedirs(extract_dir, exist_ok=True)
    with zipfile.ZipFile(raw_path, "r") as zf:
        candidates = [n for n in zf.namelist() if n.lower().endswith((".tif", ".tiff", ".asc"))]
        if not candidates:
            raise RuntimeError(f"压缩包中未找到栅格文件: {raw_path} -> {zf.namelist()}")
        target_name = candidates[0]
        target_out = os.path.join(extract_dir, os.path.basename(target_name))
        if not (os.path.exists(target_out) and os.path.getsize(target_out) > 10240):
            with zf.open(target_name) as src_f, open(target_out, "wb") as dst_f:
                dst_f.write(src_f.read())
        return target_out


def encode_to_16bit_rgb(arr: np.ndarray, enc_min: float, enc_max: float) -> np.ndarray:
    """将浮点栅格无损编码为 RGB uint8 (code=0 为 NoData, 1..65535 线性映射物理值)。"""
    h, w = arr.shape
    rgb = np.zeros((h, w, 3), dtype=np.uint8)
    valid = np.isfinite(arr)
    if not np.any(valid):
        return rgb

    span = (enc_max - enc_min) if (enc_max - enc_min) != 0 else 1.0
    norm = np.clip((arr[valid] - enc_min) / span, 0.0, 1.0)
    codes = (1 + np.rint(norm * 65534.0)).astype(np.uint16)
    rgb[valid, 0] = ((codes >> 8) & 0xFF).astype(np.uint8)
    rgb[valid, 1] = (codes & 0xFF).astype(np.uint8)
    rgb[valid, 2] = 0
    return rgb


def colorize_to_rgba(
    arr: np.ndarray,
    vmin: float,
    vmax: float,
    palette: List[Tuple[float, Tuple[int, int, int]]],
    transparent_below: Optional[float] = None,
    invert: bool = False,
) -> np.ndarray:
    """将二维浮点矩阵按控制点色带连续插值为 RGBA uint8 图像。"""
    h, w = arr.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)

    valid = np.isfinite(arr)
    if transparent_below is not None:
        valid = valid & (arr > transparent_below)

    if not np.any(valid):
        return rgba

    t = np.zeros_like(arr, dtype=np.float32)
    span = (vmax - vmin) if (vmax - vmin) != 0 else 1.0
    t[valid] = np.clip((arr[valid] - vmin) / span, 0.0, 1.0)
    if invert:
        t[valid] = 1.0 - t[valid]

    stops = np.array([p[0] for p in palette], dtype=np.float32)
    r_vals = np.array([p[1][0] for p in palette], dtype=np.float32)
    g_vals = np.array([p[1][1] for p in palette], dtype=np.float32)
    b_vals = np.array([p[1][2] for p in palette], dtype=np.float32)

    tv = t[valid]
    rgba[valid, 0] = np.clip(np.interp(tv, stops, r_vals), 0, 255).astype(np.uint8)
    rgba[valid, 1] = np.clip(np.interp(tv, stops, g_vals), 0, 255).astype(np.uint8)
    rgba[valid, 2] = np.clip(np.interp(tv, stops, b_vals), 0, 255).astype(np.uint8)
    rgba[valid, 3] = 230
    return rgba


def print_stats(label: str, arr: np.ndarray) -> Dict[str, float]:
    valid = arr[np.isfinite(arr)]
    ratio = float(valid.size) / float(arr.size) * 100.0
    if valid.size == 0:
        print(f"    [统计] {label}: 有效像元 0%!")
        return {"valid_pct": 0.0}
    stats = {
        "valid_pct": round(ratio, 2),
        "min": round(float(np.min(valid)), 4),
        "p2": round(float(np.percentile(valid, 2)), 4),
        "p50": round(float(np.percentile(valid, 50)), 4),
        "mean": round(float(np.mean(valid)), 4),
        "p98": round(float(np.percentile(valid, 98)), 4),
        "max": round(float(np.max(valid)), 4),
    }
    print(
        f"    [统计] {label}: valid={stats['valid_pct']:.1f}% | "
        f"min={stats['min']} p2={stats['p2']} p50={stats['p50']} "
        f"mean={stats['mean']} p98={stats['p98']} max={stats['max']}"
    )
    return stats


def read_and_reproject_pair(raster_path: str, cfg: Dict) -> Tuple[np.ndarray, np.ndarray, Dict]:
    """读取栅格并同时重投影至 WGS84 采样矩阵与 EPSG:3857 高清编码矩阵。"""
    with rasterio.open(raster_path) as src:
        src_crs = src.crs if src.crs is not None else CRS.from_epsg(4326)
        src_nodata = src.nodata
        scales = src.scales
        offsets = src.offsets
        print(
            f"  [元数据] shape=({src.height}, {src.width}) crs={src_crs.to_string()} "
            f"dtype={src.dtypes[0]} nodata={src_nodata}"
        )

        dst_4326_transform = from_bounds(LON_MIN, LAT_MIN, LON_MAX, LAT_MAX, VAL_N_LON, VAL_N_LAT)
        dst_3857_transform = from_bounds(X_MIN, Y_MIN, X_MAX, Y_MAX, MERC_WIDTH, MERC_HEIGHT)

        # 若为具备金字塔的超大型 GeoTIFF (/vsicurl/)，直接降采样到 ~2160x1080 节省百倍流量
        if cfg.get("use_vsicurl_overview") and src.width > 4320:
            target_h, target_w = 1080, 2160
            raw_arr = src.read(1, out_shape=(target_h, target_w), resampling=Resampling.average).astype(np.float32)
            win_transform = src.transform * src.transform.scale(src.width / target_w, src.height / target_h)
        elif src.width * src.height > 26_000_000:
            w_lon0 = max(-180.0, LON_MIN - 1.0)
            w_lon1 = min(180.0, LON_MAX + 1.0)
            w_lat0 = max(-89.9, LAT_MIN - 1.0)
            w_lat1 = min(89.9, LAT_MAX + 1.0)
            left, bottom, right, top = transform_bounds("EPSG:4326", src_crs, w_lon0, w_lat0, w_lon1, w_lat1)
            win = src.window(left, bottom, right, top).round_offsets().round_lengths()
            raw_arr = src.read(1, window=win).astype(np.float32)
            win_transform = src.window_transform(win)
        else:
            raw_arr = src.read(1).astype(np.float32)
            win_transform = src.transform

        if src_nodata is not None and not np.isnan(src_nodata):
            raw_arr[raw_arr == float(src_nodata)] = np.nan
        raw_arr[np.abs(raw_arr) > 1e20] = np.nan
        if str(src.dtypes[0]).startswith("uint16"):
            raw_arr[raw_arr == 65535.0] = np.nan
        if str(src.dtypes[0]).startswith("uint8"):
            raw_arr[raw_arr == 255.0] = np.nan
        raw_arr[raw_arr <= -9000.0] = np.nan

        sc = scales[0] if scales else 1.0
        of = offsets[0] if offsets else 0.0
        if sc != 1.0 or of != 0.0:
            raw_arr = raw_arr * float(sc) + float(of)

        # 按配置执行有效值域过滤与单位换算 (需先于重投影，避免无效值渗染邻近像元)
        if cfg.get("valid_min") is not None:
            raw_arr[raw_arr < float(cfg["valid_min"])] = np.nan
        if cfg.get("valid_max") is not None:
            raw_arr[raw_arr > float(cfg["valid_max"])] = np.nan
        if cfg.get("scale") is not None:
            raw_arr = raw_arr * float(cfg["scale"])

        resamp = Resampling.nearest if cfg.get("resampling") == "nearest" else Resampling.bilinear

        arr_4326 = np.full((VAL_N_LAT, VAL_N_LON), np.nan, dtype=np.float32)
        reproject(
            source=raw_arr,
            destination=arr_4326,
            src_transform=win_transform,
            src_crs=src_crs,
            src_nodata=np.nan,
            dst_transform=dst_4326_transform,
            dst_crs="EPSG:4326",
            dst_nodata=np.nan,
            resampling=resamp,
        )

        arr_3857 = np.full((MERC_HEIGHT, MERC_WIDTH), np.nan, dtype=np.float32)
        reproject(
            source=raw_arr,
            destination=arr_3857,
            src_transform=win_transform,
            src_crs=src_crs,
            src_nodata=np.nan,
            dst_transform=dst_3857_transform,
            dst_crs="EPSG:3857",
            dst_nodata=np.nan,
            resampling=resamp,
        )

        meta = {
            "src_crs": src_crs.to_string(),
            "src_dtype": str(src.dtypes[0]),
            "src_shape": [int(src.height), int(src.width)],
        }
        return arr_4326, arr_3857, meta


def main() -> None:
    os.makedirs(RAW_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)

    print(f"=== FAO 全球 14 套网格数据构建 ({VERSION_TAG}) ===")
    print(f"范围: LON [{LON_MIN}, {LON_MAX}], LAT [{LAT_MIN}, {LAT_MAX}]")
    print(f"EPSG:3857 16-bit 编码画布: {MERC_WIDTH} x {MERC_HEIGHT} px\n")

    processed = {}
    for cfg in DATASETS:
        key = cfg["key"]
        print(f"--- 处理图层: {key} ({cfg['name']}) ---")
        if cfg.get("use_vsicurl_overview"):
            raster_path = "/vsicurl/" + cfg["url"]
            print(f"  [COG 金字塔流式读取] {cfg['url']}")
        else:
            raw_path = download_file(cfg["url"], os.path.join(RAW_DIR, cfg["filename"]))
            raster_path = resolve_raster_path(raw_path)
        arr_4326, arr_3857, meta = read_and_reproject_pair(raster_path, cfg)
        stats = print_stats(f"{key}", arr_4326)
        processed[key] = {"cfg": cfg, "arr_4326": arr_4326, "arr_3857": arr_3857, "meta": meta, "stats": stats}

    # 交叉验证 ARDT 与 PREC / ET0
    if "fao_aridity" in processed and "fao_precip" in processed and "fao_et0" in processed:
        ardt = processed["fao_aridity"]["arr_4326"]
        prec = processed["fao_precip"]["arr_4326"]
        et0 = processed["fao_et0"]["arr_4326"]
        mask = np.isfinite(ardt) & np.isfinite(prec) & np.isfinite(et0) & (et0 > 10.0) & (prec > 5.0)
        if np.any(mask):
            ratio_med = float(np.median(ardt[mask] / np.clip(prec[mask] / et0[mask], 1e-4, None)))
            print(f"\n=== ARDT 量纲交叉验证: ARDT/(PREC/ET0) 中位数比值 = {ratio_med:.4f} ===")

    catalog_layers = {}
    print("\n=== 写出 16-bit RGB PNG、兼容 PNG、JSON 与 catalog.json ===")
    for key, item in processed.items():
        cfg = item["cfg"]
        arr_4326 = item["arr_4326"]
        arr_3857 = item["arr_3857"]
        vmin, vmax = cfg["range"]

        # 1. 16-bit 无损编码 RGB PNG
        enc_min, enc_max = cfg["encode_range"]
        raw_rgb = encode_to_16bit_rgb(arr_3857, enc_min, enc_max)
        raw_png_filename = f"{key}_3857_raw.png"
        raw_png_path = os.path.join(OUT_DIR, raw_png_filename)
        Image.fromarray(raw_rgb, mode="RGB").save(raw_png_path, optimize=True)

        codes_check = (raw_rgb[:, :, 0].astype(np.uint16) << 8) | raw_rgb[:, :, 1].astype(np.uint16)
        v_mask = codes_check > 0
        max_rt_err = 0.0
        if np.any(v_mask):
            decoded = enc_min + ((codes_check[v_mask].astype(np.float64) - 1.0) / 65534.0) * (enc_max - enc_min)
            orig_clamped = np.clip(arr_3857[v_mask].astype(np.float64), enc_min, enc_max)
            max_rt_err = float(np.max(np.abs(decoded - orig_clamped)))

        # 2. 兼容静态透明 PNG
        rgba = colorize_to_rgba(
            arr_3857, vmin, vmax, cfg["palette"], cfg.get("transparent_below"), bool(cfg.get("default_invert", False))
        )
        png_filename = f"{key}_3857.png"
        png_path = os.path.join(OUT_DIR, png_filename)
        Image.fromarray(rgba, mode="RGBA").save(png_path, optimize=True)

        # 3. 兼容 JSON
        decimals = int(cfg.get("decimals", 1))
        rows_list = []
        for r in range(VAL_N_LAT):
            row_vals = []
            for c in range(VAL_N_LON):
                v = float(arr_4326[r, c])
                row_vals.append(round(v, decimals) if math.isfinite(v) else None)
            rows_list.append(row_vals)
        val_filename = f"{key}_values.json"
        val_path = os.path.join(OUT_DIR, val_filename)
        with open(val_path, "w", encoding="utf-8") as f:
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

        raw_kb = os.path.getsize(raw_png_path) / 1024.0
        print(f"  [完成] {key:18s}: RAW_16BIT={raw_kb:6.1f} KB (max_rt_err={max_rt_err:.5f}), valid={item['stats'].get('valid_pct')}%")

        catalog_layers[key] = {
            "key": key,
            "name": cfg["name"],
            "short_name": cfg["short_name"],
            "group": cfg["group"],
            "domains": cfg["domains"],
            "icon": cfg["icon"],
            "unit": cfg["unit"],
            "decimals": decimals,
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
                "invert": bool(cfg.get("default_invert", False)),
                "smooth": cfg.get("resampling") != "nearest",
                "opacity": 0.72,
            },
            "raw_png_url": f"data/fao_grids/{raw_png_filename}?v={VERSION_TAG}",
            "png_url": f"data/fao_grids/{png_filename}?v={VERSION_TAG}",
            "values_url": f"data/fao_grids/{val_filename}?v={VERSION_TAG}",
            "stats": item["stats"],
        }

    catalog_path = os.path.join(OUT_DIR, "catalog.json")
    with open(catalog_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "version": VERSION_TAG,
                "projection": "EPSG:3857",
                "bounds": {"lon_min": LON_MIN, "lon_max": LON_MAX, "lat_min": LAT_MIN, "lat_max": LAT_MAX},
                "layers": catalog_layers,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )
    print(f"\n[全部完成] 共生成 {len(catalog_layers)} 套全球网格，目录: {catalog_path}")


if __name__ == "__main__":
    main()
