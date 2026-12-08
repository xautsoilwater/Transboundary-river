#!/usr/bin/env python3
"""
为 data/fao_dams.geojson 中所有大坝（重点覆盖 1,827 座规划建设大坝与 503 座 GDW 中亚大坝）
补全规范的中文名称 (name_zh)、国家 (country_zh)、河流 (river_zh) 与流域 (maj_basin_zh)，
确保信息卡全部以「中文名 (English Name)」中英文对照形式展示。
"""

import json
import re
from pathlib import Path
from typing import Dict

from fix_china_dam_names import (
    PLACE_ZH_MAP,
    pinyin_phrase_to_zh,
    translate_river_or_basin_zh,
)

ROOT = Path(__file__).resolve().parent.parent
DAMS_PATH = ROOT / "data" / "fao_dams.geojson"

COUNTRIES_ZH: Dict[str, str] = {
    "China": "中国", "Kazakhstan": "哈萨克斯坦", "Uzbekistan": "乌兹别克斯坦",
    "Kyrgyzstan": "吉尔吉斯斯坦", "Tajikistan": "塔吉克斯坦", "Turkmenistan": "土库曼斯坦",
    "Afghanistan": "阿富汗", "Russia": "俄罗斯", "India": "印度", "Pakistan": "巴基斯坦",
    "Nepal": "尼泊尔", "Bhutan": "不丹", "Bangladesh": "孟加拉国", "Myanmar": "缅甸",
    "Thailand": "泰国", "Laos": "老挝", "Lao PDR": "老挝", "Cambodia": "柬埔寨",
    "Vietnam": "越南", "Viet Nam": "越南", "Iran": "伊朗", "Iraq": "伊拉克",
    "Turkey": "土耳其", "Türkiye": "土耳其", "Georgia": "格鲁吉亚", "Armenia": "亚美尼亚",
    "Azerbaijan": "阿塞拜疆", "Mongolia": "蒙古", "North Korea": "朝鲜", "South Korea": "韩国",
    "Ethiopia": "埃塞俄比亚", "Egypt": "埃及", "Sudan": "苏丹", "South Sudan": "南苏丹",
    "Uganda": "乌干达", "Kenya": "肯尼亚", "Tanzania": "坦桑尼亚", "DRC": "刚果(金)",
    "Congo": "刚果", "Zambia": "赞比亚", "Zimbabwe": "津巴布韦", "Mozambique": "莫桑比克",
    "Nigeria": "尼日利亚", "Cameroon": "喀麦隆", "Angola": "安哥拉", "Namibia": "纳米比亚",
    "South Africa": "南非", "Brazil": "巴西", "Argentina": "阿根廷", "Peru": "秘鲁",
    "Ecuador": "厄瓜多尔", "Colombia": "哥伦比亚", "Bolivia": "玻利维亚", "Chile": "智利",
    "Paraguay": "巴拉圭", "Uruguay": "乌拉圭", "Venezuela": "委内瑞拉",
    "United States": "美国", "USA": "美国", "Canada": "加拿大", "Mexico": "墨西哥",
    "Montenegro": "黑山", "Serbia": "塞尔维亚", "Bosnia and Herzegovina": "波黑",
    "Albania": "阿尔巴尼亚", "Macedonia": "北马其顿", "North Macedonia": "北马其顿",
    "Greece": "希腊", "Bulgaria": "保加利亚", "Romania": "罗马尼亚", "Croatia": "克罗地亚",
    "Slovenia": "斯洛文尼亚", "Austria": "奥地利", "Germany": "德国", "France": "法国",
    "Spain": "西班牙", "Portugal": "葡萄牙", "Italy": "意大利", "Switzerland": "瑞士",
    "Ukraine": "乌克兰", "Belarus": "白俄罗斯", "Poland": "波兰", "Norway": "挪威",
    "Sweden": "瑞典", "Finland": "芬兰", "Indonesia": "印度尼西亚", "Malaysia": "马来西亚",
}

BASIN_ZH: Dict[str, str] = {
    "danube": "多瑙河", "indus": "印度河", "ganges": "恒河", "ganges-brahmaputra-meghna": "恒河-雅鲁藏布江",
    "brahmaputra": "雅鲁藏布江-布拉马普特拉河", "mekong": "澜沧江-湄公河", "salween": "怒江-萨尔温江",
    "irrawaddy": "伊洛瓦底江", "amu darya": "阿姆河", "syr darya": "锡尔河", "aral sea": "咸海流域",
    "ili": "伊犁河", "tarim": "塔里木河", "irtysh": "额尔齐斯河", "ob": "鄂毕河", "yenisei": "叶尼塞河",
    "amur": "黑龙江", "tumen": "图们江", "yalu": "鸭绿江", "red": "红河",
    "tigris-euphrates": "底格里斯-幼发拉底河", "nile": "尼罗河", "congo": "刚果河",
    "niger": "尼日尔河", "benue (niger)": "贝努埃河(尼日尔河)", "zambezi": "赞比西河",
    "amazon": "亚马逊河", "la plata": "拉普拉塔河", "parana": "巴拉那河", "orinoco": "奥里诺科河",
    "columbia": "哥伦比亚河", "colorado": "科罗拉多河", "rio grande": "格兰德河",
    "drin": "德林河", "vardar": "瓦尔达尔河", "maritsa": "马里察河", "fraser": "弗雷泽河",
    "cunene (kunene)": "库内内河", "kunene": "库内内河", "kaduna": "卡杜纳河",
    "komati": "科马蒂河", "lake turkana": "图尔卡纳湖", "lualaba": "卢阿拉巴河", "luapula": "卢阿普拉河",
    "juba-shibelli": "朱巴-谢贝利河", "kura-araks": "库拉-阿拉斯河", "ural": "乌拉尔河",
    "kabul": "喀布尔河", "helmand": "赫尔曼德河", "chu-talas": "楚河-塔拉斯河",
}

FAMOUS_INTL_DAMS: Dict[str, str] = {
    "rogun": "罗贡大坝", "nurek": "努列克大坝", "kambarata": "坎巴拉塔水电站",
    "kambarata 1": "坎巴拉塔1号水电站", "kambarata-1": "坎巴拉塔1号水电站",
    "kambarata 2": "坎巴拉塔2号水电站", "kambarata-2": "坎巴拉塔2号水电站",
    "dasu": "达苏水电站", "diamer-bhasha": "迪阿莫-巴沙大坝", "diamer bhasha": "迪阿莫-巴沙大坝",
    "bunji": "邦吉水电站", "pancheswar": "潘切什瓦尔大坝", "kishanganga": "基申甘加水电站",
    "pakal dul": "帕卡尔杜尔水电站", "myitsone": "密松水电站", "pak beng": "帕本水电站",
    "luang prabang": "琅勃拉邦水电站", "xayaburi": "沙耶武里水电站", "sambor": "桑博水电站",
    "stung treng": "上丁水电站", "tasang": "塔桑水电站", "hatgyi": "哈吉水电站",
    "grand ethiopian renaissance": "复兴大坝", "gerd": "复兴大坝", "karuma": "卡鲁玛水电站",
    "murchison": "默奇森水电站", "inga": "英加水电站", "grand inga": "大英加水电站",
    "rufiiji": "鲁菲吉水电站", "stiegler's gorge": "斯蒂格勒峡谷水电站", "batoka gorge": "巴托卡峡谷水电站",
    "belo monte": "美丽山水电站", "itaipu": "伊泰普水电站", "yacireta": "亚西雷塔水电站",
    "kakhovka": "卡霍夫卡水电站", "dnipro": "第聂伯河水电站", "ilisu": "伊利苏大坝",
    "ataturk": "阿塔图尔克大坝", "keban": "凯班大坝", "mosul": "摩苏尔大坝",
    "kajaki": "卡贾基大坝", "dahla": "达赫拉大坝", "salma": "萨尔马大坝",
    "kapchagay": "卡普恰盖水库", "kapshagay": "卡普恰盖水库", "bukhtarma": "布赫塔尔马水库",
    "shulba": "舒尔宾斯克水电站", "shulbinsk": "舒尔宾斯克水电站", "chardara": "沙尔达拉水库",
    "toktogul": "托克托古尔水库", "tuyamuyun": "图亚穆云水库", "charvak": "恰尔瓦克水库",
    "andijan": "安集延水库", "kayrakkum": "凯拉库姆水库", "sangtuda": "桑格图达水电站",
}

# 干净的国际拉丁音节转写表（避免“恩格”“克斯伊”等生硬拼写）
DIGRAPHS = [
    ("sh", "什"), ("ch", "奇"), ("zh", "日"), ("kh", "赫"), ("ts", "茨"), ("tz", "茨"),
    ("ph", "菲"), ("th", "蒂"), ("qu", "库"), ("ng", "恩"), ("ck", "克"),
    ("au", "奥"), ("ou", "欧"), ("oo", "乌"), ("ee", "伊"), ("ea", "伊"), ("ai", "艾"), ("ei", "埃"),
    ("ia", "亚"), ("io", "约"), ("iu", "尤"), ("ya", "亚"), ("ye", "耶"), ("yo", "约"), ("yu", "尤"),
]
CONSONANT_VOWEL = {
    "b": "巴", "c": "卡", "d": "达", "f": "法", "g": "加", "h": "哈", "j": "贾", "k": "卡",
    "l": "拉", "m": "马", "n": "纳", "p": "帕", "q": "卡", "r": "拉", "s": "萨", "t": "塔",
    "v": "瓦", "w": "瓦", "x": "克", "y": "亚", "z": "扎",
}
SIMPLE_SYL = {
    "ba": "巴", "be": "贝", "bi": "比", "bo": "博", "bu": "布",
    "ca": "卡", "ce": "切", "ci": "奇", "co": "科", "cu": "库",
    "da": "达", "de": "德", "di": "迪", "do": "多", "du": "杜",
    "fa": "法", "fe": "费", "fi": "菲", "fo": "福", "fu": "富",
    "ga": "加", "ge": "格", "gi": "吉", "go": "戈", "gu": "古",
    "ha": "哈", "he": "赫", "hi": "希", "ho": "霍", "hu": "胡",
    "ja": "贾", "je": "杰", "ji": "吉", "jo": "乔", "ju": "朱",
    "ka": "卡", "ke": "克", "ki": "基", "ko": "科", "ku": "库",
    "la": "拉", "le": "莱", "li": "利", "lo": "洛", "lu": "卢",
    "ma": "马", "me": "梅", "mi": "米", "mo": "莫", "mu": "穆",
    "na": "纳", "ne": "内", "ni": "尼", "no": "诺", "nu": "努",
    "pa": "帕", "pe": "佩", "pi": "皮", "po": "波", "pu": "普",
    "ra": "拉", "re": "雷", "ri": "里", "ro": "罗", "ru": "鲁",
    "sa": "萨", "se": "塞", "si": "西", "so": "索", "su": "苏",
    "ta": "塔", "te": "特", "ti": "蒂", "to": "托", "tu": "图",
    "va": "瓦", "ve": "韦", "vi": "维", "vo": "沃", "vu": "武",
    "wa": "瓦", "we": "韦", "wi": "威", "wo": "沃", "wu": "乌",
    "za": "扎", "ze": "泽", "zi": "济", "zo": "佐", "zu": "祖",
    "a": "阿", "e": "埃", "i": "伊", "o": "奥", "u": "乌",
}

WORD_MAP: Dict[str, str] = {
    "upper": "上", "lower": "下", "middle": "中", "new": "新", "old": "老",
    "great": "大", "grand": "大", "big": "大", "small": "小", "little": "小",
    "north": "北", "south": "南", "east": "东", "west": "西",
    "lake": "湖", "river": "河", "dam": "大坝", "reservoir": "水库",
    "hydro": "水电", "hydropower": "水电站", "hpp": "水电站", "project": "工程",
    "station": "电站", "plant": "电站", "stage": "期", "phase": "期",
    "cascade": "梯级", "weir": "拦河堰", "barrage": "拦河坝", "san": "圣", "santa": "圣",
    "salto": "瀑布", "rio": "河", "del": "", "de": "", "la": "", "el": "", "in": "", "province": "省",
}


def translit_intl_word(w: str) -> str:
    lw = re.sub(r"[^a-z]", "", w.lower())
    if not lw:
        return ""
    if lw in WORD_MAP:
        return WORD_MAP[lw]
    res = []
    i = 0
    while i < len(lw):
        if i + 2 <= len(lw) and lw[i:i+2] in SIMPLE_SYL:
            res.append(SIMPLE_SYL[lw[i:i+2]])
            i += 2
        elif i + 2 <= len(lw) and any(lw.startswith(dg, i) for dg, _ in DIGRAPHS):
            for dg, zh in DIGRAPHS:
                if lw.startswith(dg, i):
                    res.append(zh)
                    i += len(dg)
                    break
        elif lw[i] in SIMPLE_SYL:
            res.append(SIMPLE_SYL[lw[i]])
            i += 1
        elif lw[i] in CONSONANT_VOWEL:
            res.append(CONSONANT_VOWEL[lw[i]])
            i += 1
        else:
            i += 1
    return "".join(res)


def translate_intl_dam_name(raw_name: str, is_planned: bool) -> str:
    s = re.sub(r"\s+", " ", (raw_name or "").strip())
    if not s:
        return "规划大坝" if is_planned else "水利枢纽"

    low = s.lower()
    if low in FAMOUS_INTL_DAMS:
        return FAMOUS_INTL_DAMS[low]

    # 先清理常见尾巴 "24MW Hydropower Project in Yunnan Province +"
    s_clean = re.sub(r"\+", "", s).strip()
    m_prov = re.search(r"\bin\s+([A-Za-z\s]+?)\s+Province\b", s_clean, flags=re.I)
    prov_zh = ""
    if m_prov:
        p_key = m_prov.group(1).strip().lower()
        prov_zh = PLACE_ZH_MAP.get(p_key, translit_intl_word(p_key))
        s_clean = s_clean[:m_prov.start()].strip()

    s_clean = re.sub(r"\b\d+(?:\.\d+)?\s*MW\b", "", s_clean, flags=re.I).strip()
    s_clean = re.sub(r"\bHydropower\s+Project\b", "", s_clean, flags=re.I).strip()

    low_c = s_clean.lower()
    if low_c in FAMOUS_INTL_DAMS:
        base = FAMOUS_INTL_DAMS[low_c]
    else:
        tokens = [t for t in re.split(r"[\s\-_/]+", s_clean) if t]
        parts = []
        for tok in tokens:
            tl = tok.lower()
            if tl in FAMOUS_INTL_DAMS:
                parts.append(FAMOUS_INTL_DAMS[tl])
            elif tl in WORD_MAP:
                wzh = WORD_MAP[tl]
                if wzh:
                    parts.append(wzh)
            elif tok.isdigit() or re.match(r"^[IVXivx]+$", tok):
                parts.append(tok + "号")
            else:
                parts.append(translit_intl_word(tok))
        base = "".join(parts) or s_clean
        if not any(base.endswith(x) for x in ("大坝", "水库", "水电站", "电站", "工程", "堰", "坝")):
            base += ("水电站" if is_planned else "水库")

    return f"{prov_zh}{base}" if prov_zh and not base.startswith(prov_zh) else base


def main() -> None:
    fc = json.loads(DAMS_PATH.read_text(encoding="utf-8"))
    updated = 0

    for feat in fc.get("features", []):
        p = feat.get("properties") or {}
        country = (p.get("country") or "").strip()
        if country and not p.get("country_zh"):
            p["country_zh"] = COUNTRIES_ZH.get(country, country)

        # 流域与河流中文对照
        maj = (p.get("maj_basin") or "").strip()
        if maj and not p.get("maj_basin_zh"):
            p["maj_basin_zh"] = BASIN_ZH.get(maj.lower(), translate_river_or_basin_zh(maj) if "china" in country.lower() else maj)

        riv = (p.get("river") or "").strip()
        if riv and not p.get("river_zh"):
            if "china" in country.lower():
                p["river_zh"] = translate_river_or_basin_zh(riv)
            elif riv.lower() in BASIN_ZH:
                p["river_zh"] = BASIN_ZH[riv.lower()]

        # 为所有规划大坝 (TFDD-PDAM) 或尚无 name_zh 的大坝生成规范中文名
        if str(p.get("id", "")).startswith(("TFDD-PDAM-", "GDW-DAM-")) or not p.get("name_zh"):
            raw = (p.get("name") or "").strip()
            is_planned = p.get("dam_status") == "planned"
            if "china" in country.lower():
                s_cn = re.sub(r"\+", "", raw).strip()
                s_cn = re.sub(r"\bin\s+[A-Za-z\s]+?\s+Province\b.*$", "", s_cn, flags=re.I).strip()
                s_cn = re.sub(r"\b\d+(?:\.\d+)?\s*MW.*$", "", s_cn, flags=re.I).strip()
                s_cn = re.sub(r"\bHydropower\s*(?:Project|Station|Plant)?\b.*$", "", s_cn, flags=re.I).strip()
                s_cn = re.sub(r"[’'`]", "", s_cn).strip()
                zh = pinyin_phrase_to_zh(s_cn)
                if is_planned and zh.endswith("水库"):
                    zh = zh[:-2] + "水电站"
                elif is_planned and not any(zh.endswith(x) for x in ("水电站", "大坝", "水利枢纽", "电站")):
                    zh += "水电站"
                p["name_zh"] = zh or raw
            else:
                p["name_zh"] = translate_intl_dam_name(raw, is_planned)
            updated += 1

    DAMS_PATH.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Updated name_zh for {updated} dams (total features: {len(fc.get('features', []))})")


if __name__ == "__main__":
    main()
