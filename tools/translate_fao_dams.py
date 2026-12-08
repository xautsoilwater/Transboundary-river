#!/usr/bin/env python3
"""
为 wefe_dss_platform/data/fao_dams.geojson 中的全部 2,310 座 FAO 水坝
生成规范中文译名 (name_zh)、国家中文名 (country_zh)、河流中文名 (river_zh) 与流域中文名 (basin_zh)。
"""

import json
import re
from pathlib import Path
from typing import Dict

from translate_grdc_names import EXACT_DICT as GRDC_EXACT_DICT
from translate_grdc_names import transliterate_word

DAMS_PATH = Path(__file__).resolve().parent.parent / "data" / "fao_dams.geojson"

COUNTRY_ZH: Dict[str, str] = {
    "Armenia": "亚美尼亚",
    "Azerbaijan": "阿塞拜疆",
    "Bangladesh": "孟加拉国",
    "Bhutan": "不丹",
    "Brunei Darussalam": "文莱",
    "Cambodia": "柬埔寨",
    "China": "中国",
    "Democratic People's Republic of Korea": "朝鲜",
    "Georgia": "格鲁吉亚",
    "India": "印度",
    "Indonesia": "印度尼西亚",
    "Iran (Islamic Republic of)": "伊朗",
    "Iraq": "伊拉克",
    "Jordan": "约旦",
    "Kazakhstan": "哈萨克斯坦",
    "Lao People's Democratic Republic": "老挝",
    "Lebanon": "黎巴嫩",
    "Malaysia": "马来西亚",
    "Myanmar": "缅甸",
    "Nepal": "尼泊尔",
    "Oman": "阿曼",
    "Pakistan": "巴基斯坦",
    "Papua New Guinea": "巴布亚新几内亚",
    "Philippines": "菲律宾",
    "Republic of Korea": "韩国",
    "Saudi Arabia": "沙特阿拉伯",
    "Sri Lanka": "斯里兰卡",
    "Syrian Arab Republic": "叙利亚",
    "Tajikistan": "塔吉克斯坦",
    "Thailand": "泰国",
    "Turkey": "土耳其",
    "Turkmenistan": "土库曼斯坦",
    "United Arab Emirates": "阿联酋",
    "Viet Nam": "越南",
    "Yemen": "也门",
}

DAM_EXACT_ZH: Dict[str, str] = {
    # 中亚核心水利枢纽 / 水库 / 大坝精准译名（按中文水利工程习惯命名）
    "DOSTLUK": "友谊水利枢纽（多斯特卢克）",
    "GOR-GOR": "戈尔-戈尔水库",
    "SARY-YAZY": "萨雷亚济水库",
    "TEJEN-1": "捷詹1号水库",
    "TEJEN-2": "捷詹2号水库",
    "KOLKHOZBENT": "集体农庄拦河堰",
    "OGUZKHAN": "乌古斯汗水库",
    "YOLOTAN": "约洛坦拦河枢纽",
    "GINDIKUSH": "兴都库什水利枢纽",
    "ZEID": "泽伊德水库",
    "MAMEDKUL": "马梅德库尔水库",
    "GYZYL-AY": "克孜勒阿伊水库",
    "CENTRALNAYA": "中央水电站枢纽",
    "PERAPADNAYA": "落差水电站枢纽",
    "DELILY": "德利雷水库",
    "SELBUR": "谢利布尔水库",
    "SARBAND (GOLOVNAYA)": "萨尔班德（戈洛夫纳亚）水利枢纽",
    "KURTLY": "库尔特雷水库",
    "SANGTUDA 1": "桑格图达1号水利枢纽",
    "SANGTUDA 2": "桑格图达2号水利枢纽",
    "BOYGOZI": "博伊戈济水利枢纽",
    "KOPETDAG": "科佩特达格水库",
    "MUMINABAD": "穆米纳巴德水库",
    "NUREK": "努列克大坝",
    "ROGUN": "罗贡大坝",
    "KATTASOY": "卡塔萨伊水库",
    "DAHANASOY": "达哈纳萨伊水库",
    "FARKHAD": "法尔哈德水利枢纽",
    "KAYRAKKUM": "凯拉库姆水库",
    "CHARDARYA": "沙尔达拉水库",
    "TERS-ASHIBULAK": "捷尔斯-阿希布拉克水库",
    "TASOTKEL": "塔索特克尔水库",
    "KAPSHAGAY": "卡普恰盖水库",
    "BUKHTARMA (ZAISAN LAKE)": "布赫塔尔马水库（斋桑泊）",
    "UST-KAMENOGORSK": "乌斯季卡缅诺戈尔斯克水利枢纽",
    "SHULBA": "舒尔宾斯克水利枢纽",
    "ASTANA": "阿斯塔纳水库",
    "SELETY": "谢列特水库",
    "UPPER TOBOL (VERKHNE-TOBOLSKOE)": "上托博尔水库",
    "SERGEEV": "谢尔盖耶夫卡水库",
    # 亚洲及中东知名特大型水利工程
    "THARTAR": "萨尔萨尔水库",
    "ATATÜRK": "阿塔图尔克大坝",
    "ATATURK": "阿塔图尔克大坝",
    "THREE GORGES": "三峡水利枢纽（三峡大坝）",
    "GEZHOUBA": "葛洲坝水利枢纽",
    "KEBAN": "凯班大坝",
    "LONGTAN": "龙滩水电站大坝",
    "RAZA DYKE": "拉扎堤坝",
    "LONGYANGXIA": "龙羊峡水库",
    "LIUJIAXIA": "刘家峡水库",
    "XIN'ANJIANG": "新安江水库",
    "DANJIANGKOU": "丹江口水库",
    "KAPTAI": "卡普泰水库",
    "BEDIRKALE": "贝迪尔卡莱水库",
    "MINGACEVIR": "明盖恰乌尔水库",
    "TÜRKMENLI": "土库曼利水库",
    "XIAOWAN": "小湾水利枢纽",
    "SHUIFENG": "水丰水库",
    "XINFENGJIANG": "新丰江水库",
    "SULTAN MAHMUD": "苏丹马哈茂德水库（肯逸湖）",
    "SANHEZHA (HONGZEHU)": "三河闸（洪泽湖）",
    "BHUMIPOL": "普密蓬大坝",
    "BHUMIBOL": "普密蓬大坝",
    "XIAOLANGDI": "小浪底水利枢纽",
    "MOSUL": "摩苏尔大坝",
    "AL TABQA": "塔布卡大坝",
    "TARBELA": "塔贝拉大坝",
    "MANGLA": "曼格拉大坝",
    "TIANSHENGQIAO NO.1": "天生桥一级水利枢纽",
    "SANMENXIA": "三门峡水利枢纽",
    "KARAKAYA": "卡拉卡亚大坝",
    "SIRIKIT": "诗丽吉王后水库",
    "SARDAR SAROVAR": "萨达尔·萨罗瓦尔大坝",
    "ERTAN": "二滩水利枢纽",
    "BAISHAN": "白山水库",
    "FENGMAN": "丰满水库",
    "MIYUN": "密云水库",
    "GUANTING": "官厅水库",
    "BHAKRA": "巴克拉大坝",
    "HIRAKUD": "希拉库德大坝",
    "HOA BINH": "和平水利枢纽",
    "SON LA": "山萝水利枢纽",
    "ILISU": "伊利苏大坝",
    "HADITHA": "哈迪塞大坝",
    "AKHURYAN": "阿胡良水库",
}

HYDRO_EXACT_ZH: Dict[str, str] = {
    **GRDC_EXACT_DICT,
    "TEDZHEN": "捷詹河",
    "MURGHAB": "穆尔加布河",
    "KARA KUM CANAL": "卡拉库姆运河",
    "ATREK": "阿特列克河",
    "VAKHSH": "瓦赫什河",
    "KIZILSU": "克孜勒苏河",
    "PANJ (AMU DARYA)": "喷赤河（阿姆河）",
    "OBI SURKH": "奥比苏尔赫河",
    "KATTASOY": "卡塔萨伊河",
    "DAHANASOY": "达哈纳萨伊河",
    "SYR DARYA": "锡尔河",
    "AMU DARYA": "阿姆河",
    "TERS": "捷尔斯河",
    "SHU": "楚河",
    "CHU-TALAS": "楚河-塔拉斯河流域",
    "ILI": "伊犁河",
    "BALKHASH-ALAKOL": "巴尔喀什湖-阿拉湖流域",
    "IRTYSH": "额尔齐斯河",
    "OB": "鄂毕河流域",
    "ESIL": "伊希姆河（叶西尔河）",
    "SELETY": "谢列特河",
    "TOBYL": "托博尔河",
    "FIRAT": "幼发拉底河",
    "EUPHRATES": "幼发拉底河",
    "TIGRIS": "底格里斯河",
    "TIGRIS / EUPHRATES": "底格里斯河 / 幼发拉底河流域",
    "YANGTZE": "长江",
    "YELLOW": "黄河",
    "HUANG HE": "黄河",
    "HANSHUI": "汉江",
    "HONGSHUI": "红水河",
    "MEKONG": "澜沧江-湄公河",
    "YALUJIANG": "鸭绿江",
    "HUAIHE": "淮河",
    "XIN'ANJIANG": "新安江",
    "XINFENGJIANG": "新丰江",
    "INDUS": "印度河",
    "KURA": "库拉河",
    "BASIN OF KURA RIVER": "库拉河流域",
    "ARAKS": "阿拉斯河",
    "KARNAFULI": "戈尔诺普利河",
    "PING": "宾河",
    "NAN": "楠河",
    "YESILIRMAK": "耶希尔河",
    "KIZILIRMAK": "克孜勒河",
}


def _infer_engineering_suffix(raw_name: str, props: dict) -> str:
    """结合原名工程关键词、坝高、库容与用途，推断符合中文水利习惯的工程后缀。"""
    u = (raw_name or "").upper()
    if re.search(r"\bBARRAGE\b", u):
        return "拦河闸"
    if re.search(r"\b(WEIR|ANICUT)\b", u):
        return "拦河堰"
    if re.search(r"\b(DYKE|DIKE)\b", u):
        return "堤坝"
    if re.search(r"\b(RESERVOIR|SAGAR|TANK|LAKE)\b", u):
        return "水库"
    if re.search(r"\b(HE|HYDRO)\b", u):
        return "水利枢纽"

    h = props.get("height_m") or 0
    cap = props.get("capacity_hm3") or 0
    purps = props.get("purposes") or []
    has_hydro = "水电" in purps
    has_irrig_or_ws = ("灌溉" in purps) or ("供水" in purps) or ("防洪" in purps)

    if has_hydro and has_irrig_or_ws and (cap >= 100 or h >= 45):
        return "水利枢纽"
    if h >= 60 and not has_irrig_or_ws:
        return "大坝"
    if has_irrig_or_ws or cap >= 5:
        return "水库"
    if h > 0:
        return "大坝"
    return "水库"


def translate_hydro_name(raw: str, append_dam: bool = False, props: dict = None) -> str:
    if not raw:
        return ""
    s = raw.strip()
    upper = s.upper()
    if append_dam and upper in DAM_EXACT_ZH:
        return DAM_EXACT_ZH[upper]
    suffix = _infer_engineering_suffix(s, props or {}) if append_dam else ""
    if upper in HYDRO_EXACT_ZH:
        res = HYDRO_EXACT_ZH[upper]
        return (res + suffix) if (append_dam and not res.endswith(("坝", "闸", "水库", "枢纽", "堰"))) else res

    # 处理括号如 "Name (Alias)"
    m = re.match(r"^(.+?)\s*\((.+?)\)\s*$", s)
    if m:
        main_zh = translate_hydro_name(m.group(1), append_dam=False)
        sub_zh = translate_hydro_name(m.group(2), append_dam=False)
        res = f"{main_zh}（{sub_zh}）" if sub_zh else main_zh
        return (res + suffix) if (append_dam and not res.endswith(("坝", "闸", "水库", "枢纽", "堰"))) else res

    # 剥离英文后缀词，避免 "Sukkur Barrage" 音译成 "苏库尔巴拉格拦河闸"
    cleaned = re.sub(
        r"\b(Barrage|Weir|Anicut|Reservoir|Dam|Lake|Dyke|Dike|Project|HE)\b",
        " ",
        s,
        flags=re.IGNORECASE,
    )
    tokens = [t for t in re.split(r"[\s\-_/.,]+", cleaned) if t]
    if not tokens:
        tokens = [t for t in re.split(r"[\s\-_/.,]+", s) if t]
    if not tokens:
        return ""
    zh_parts = []
    for tok in tokens:
        tu = tok.upper()
        if tu in HYDRO_EXACT_ZH:
            zh_parts.append(HYDRO_EXACT_ZH[tu])
        elif re.fullmatch(r"\d+|NO\.\d+|I+|V+", tu):
            zh_parts.append(tok)
        else:
            zh_parts.append(transliterate_word(tok))
    res = "".join(zh_parts)
    if append_dam and not res.endswith(("坝", "闸", "水库", "枢纽", "堰")):
        res += suffix
    return res


def main() -> None:
    with open(DAMS_PATH, "r", encoding="utf-8") as f:
        gj = json.load(f)

    feats = gj.get("features", [])
    for feat in feats:
        p = feat.get("properties", {})
        name = p.get("name") or ""
        country = p.get("country") or ""
        river = p.get("river") or ""
        maj_basin = p.get("maj_basin") or ""
        sub_basin = p.get("sub_basin") or ""

        p["name_zh"] = translate_hydro_name(name, append_dam=True, props=p)
        if country:
            p["country_zh"] = COUNTRY_ZH.get(country, translate_hydro_name(country, append_dam=False))
        if river:
            p["river_zh"] = translate_hydro_name(river, append_dam=False)
        if maj_basin:
            p["maj_basin_zh"] = translate_hydro_name(maj_basin, append_dam=False)
        if sub_basin:
            p["sub_basin_zh"] = translate_hydro_name(sub_basin, append_dam=False)

    with open(DAMS_PATH, "w", encoding="utf-8") as f:
        json.dump(gj, f, ensure_ascii=False, separators=(",", ":"))

    print(f"已为 {len(feats)} 座水坝补齐中文译名 -> {DAMS_PATH}")
    for feat in feats[:10]:
        p = feat["properties"]
        print(f"  {p['name']} -> {p['name_zh']} | {p.get('country_zh')} | {p.get('river_zh')}")


if __name__ == "__main__":
    main()
