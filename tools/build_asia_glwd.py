#!/usr/bin/env python3
"""
从 WWF GLWD Level 1 (glwd_1.geojson) 提取亚洲区域 (25°E–155°E, 10°S–65°N)
大型湖泊、水库与重要湿地矢量，补齐中文名称、水文蓄水量/入流/集水区属性，
导出为 wefe_dss_platform/data/asia_glwd.geojson。
"""

import json
import re
from pathlib import Path
from typing import Dict

from build_hydropower_db import COUNTRY_ZH
from translate_fao_dams import HYDRO_EXACT_ZH, translate_hydro_name
from translate_grdc_names import EXACT_DICT as GRDC_EXACT_DICT
from translate_grdc_names import transliterate_word

ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_GLWD = ROOT_DIR / "data" / "raw" / "glwd_1.geojson"
OUT_PATH = ROOT_DIR / "data" / "asia_glwd.geojson"

TYPE_ZH: Dict[str, str] = {
    "Lake": "天然湖泊",
    "Reservoir": "大型水库",
    "River": "河道水体",
    "Freshwater Marsh, Floodplain": "淡水沼泽/泛洪湿地",
    "Swamp Forest, Flooded Forest": "沼泽森林/湿林",
    "Coastal Wetland": "滨海湿地",
    "Pan, Brackish/Saline Wetland": "咸水/盐沼湿地",
    "Bog, Fen, Mire": "泥炭沼泽",
    "Intermittent Wetland/Lake": "季节性湿地/干湖",
}

LAKE_EXACT_ZH: Dict[str, str] = {
    "CASPIAN SEA": "里海",
    "ARAL SEA": "咸海",
    "LAKE BALKHASH": "巴尔喀什湖",
    "BALKHASH": "巴尔喀什湖",
    "LAKE BAIKAL": "贝加尔湖",
    "ISSYK-KUL": "伊塞克湖",
    "LAKE ISSYK-KUL": "伊塞克湖",
    "ZAISAN": "斋桑泊",
    "LAKE ZAISAN": "斋桑泊",
    "ALAKOL": "阿拉湖",
    "TENGIZ": "田吉兹湖",
    "QINGHAI LAKE": "青海湖",
    "POYANG HU": "鄱阳湖",
    "DONGTING HU": "洞庭湖",
    "TAI HU": "太湖",
    "HONGZE HU": "洪泽湖",
    "CHAO HU": "巢湖",
    "HULUN HU": "呼伦湖",
    "NAM TSO": "纳木错",
    "SELING CO": "色林错",
    "LOP NUR": "罗布泊",
    "BOSTON LAKE": "博斯腾湖",
    "BOSTEN LAKE": "博斯腾湖",
    "TONLE SAP": "洞里萨湖",
    "LAKE VAN": "凡湖",
    "LAKE URMIA": "乌尔米耶湖",
    "DEAD SEA": "死海",
    "LAKE BIWA": "琵琶湖",
    "LAKE TOBA": "多巴湖",
}


def _translate_glwd_name(raw_name: str, wtype: str) -> str:
    if not raw_name:
        tzh = TYPE_ZH.get(wtype, "水体/湿地")
        return f"未命名{tzh}"
    u = raw_name.strip().upper()
    if u in LAKE_EXACT_ZH:
        return LAKE_EXACT_ZH[u]
    if u in HYDRO_EXACT_ZH:
        return HYDRO_EXACT_ZH[u]
    tokens = [t for t in re.split(r"[\s\-_/(),]+", raw_name.strip()) if t]
    parts = []
    for tok in tokens:
        tu = tok.upper()
        if tu in GRDC_EXACT_DICT:
            parts.append(GRDC_EXACT_DICT[tu])
        elif tu in {"LAKE", "OZ.", "OZERO"}:
            parts.append("湖")
        elif tu in {"RESERVOIR", "VDKHR", "RES."}:
            parts.append("水库")
        elif tu in {"MARSH", "SWAMP", "WETLAND"}:
            parts.append("湿地")
        else:
            parts.append(transliterate_word(tok))
    zh = "".join(parts)
    if wtype == "Reservoir" and not zh.endswith(("水库", "枢纽")):
        zh += "水库"
    elif wtype == "Lake" and not zh.endswith(("湖", "海", "泊", "错", "池")):
        zh += "湖"
    return zh or raw_name


def main() -> None:
    with open(RAW_GLWD, "r", encoding="utf-8") as f:
        gj = json.load(f)

    out_feats = []
    for ft in gj.get("features", []):
        p = ft.get("properties") or {}
        lon = float(p.get("LONG_DEG") or 0)
        lat = float(p.get("LAT_DEG") or 0)
        if not (25 <= lon <= 155 and -10 <= lat <= 65):
            continue

        wtype = (p.get("TYPE") or "Lake").strip()
        raw_name = (p.get("LAKE_NAME") or p.get("DAM_NAME") or "").strip()
        name_zh = _translate_glwd_name(raw_name, wtype)
        c_en = (p.get("COUNTRY") or "").strip()
        c_zh = COUNTRY_ZH.get(c_en, c_en)
        river_en = (p.get("RIVER") or "").strip()
        river_zh = translate_hydro_name(river_en, append_dam=False) if river_en else ""
        vol_ckm = float(p.get("VOLUME_CKM") or 0)
        vol_yi_m3 = round(vol_ckm * 10.0, 2) if vol_ckm > 0 else None

        uses = [u for u in (p.get("USE_1"), p.get("USE_2"), p.get("USE_3")) if u]

        out_feats.append({
            "type": "Feature",
            "geometry": ft.get("geometry"),
            "properties": {
                "id": f"GLWD_{p.get('GLWD_ID')}",
                "name": raw_name or f"{wtype} #{p.get('GLWD_ID')}",
                "name_zh": name_zh,
                "type_en": wtype,
                "type_zh": TYPE_ZH.get(wtype, wtype),
                "area_km2": round(float(p.get("AREA_SKM") or 0), 2),
                "perim_km": round(float(p.get("PERIM_KM") or 0), 1),
                "elev_m": p.get("ELEV_M"),
                "catch_km2": round(float(p.get("CATCH_TSKM") or 0) * 1000.0, 0) if p.get("CATCH_TSKM") else None,
                "inflow_m3s": round(float(p.get("INFLOW_CMS") or 0), 1) if p.get("INFLOW_CMS") else None,
                "volume_yi_m3": vol_yi_m3,
                "country": c_en,
                "country_zh": c_zh,
                "sec_country": (p.get("SEC_CNTRY") or "").strip(),
                "river": river_en,
                "river_zh": river_zh,
                "near_city": (p.get("NEAR_CITY") or "").strip(),
                "dam_height_m": p.get("DAM_HEIGHT") or None,
                "dam_year": p.get("DAM_YEAR") or None,
                "uses": uses,
                "centroid": [round(lon, 4), round(lat, 4)],
            },
        })

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(
            {"type": "FeatureCollection", "name": "Asia_GLWD_Lakes_Wetlands", "features": out_feats},
            f,
            ensure_ascii=False,
            separators=(",", ":"),
        )
    print(f"EXPORTED {len(out_feats)} Asia GLWD features -> {OUT_PATH} ({OUT_PATH.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
