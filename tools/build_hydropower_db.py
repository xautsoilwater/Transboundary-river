#!/usr/bin/env python3
"""
从 WRI Global Power Plant Database 提取全球水电站 (primary_fuel == 'Hydro')，
清洗工程与发电量属性、补齐规范中文译名 (name_zh / country_zh)，
并导出为 wefe_dss_platform/data/hydropower_plants.geojson。
"""

import csv
import json
import re
from pathlib import Path
from typing import Dict, Optional, Tuple

from translate_grdc_names import EXACT_DICT as GRDC_EXACT_DICT
from translate_grdc_names import transliterate_word

ROOT_DIR = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT_DIR / "data" / "raw" / "global_power_plant_database.csv"
OUT_PATH = ROOT_DIR / "data" / "hydropower_plants.geojson"

COUNTRY_ZH: Dict[str, str] = {
    "Afghanistan": "阿富汗",
    "Albania": "阿尔巴尼亚",
    "Algeria": "阿尔及利亚",
    "Angola": "安哥拉",
    "Argentina": "阿根廷",
    "Armenia": "亚美尼亚",
    "Australia": "澳大利亚",
    "Austria": "奥地利",
    "Azerbaijan": "阿塞拜疆",
    "Bangladesh": "孟加拉国",
    "Belarus": "白俄罗斯",
    "Belgium": "比利时",
    "Belize": "伯利兹",
    "Benin": "贝宁",
    "Bhutan": "不丹",
    "Bolivia": "玻利维亚",
    "Bosnia and Herzegovina": "波黑",
    "Brazil": "巴西",
    "Bulgaria": "保加利亚",
    "Burkina Faso": "布基纳法索",
    "Burundi": "布隆迪",
    "Cambodia": "柬埔寨",
    "Cameroon": "喀麦隆",
    "Canada": "加拿大",
    "Central African Republic": "中非",
    "Chile": "智利",
    "China": "中国",
    "Colombia": "哥伦比亚",
    "Congo": "刚果(布)",
    "Costa Rica": "哥斯达黎加",
    "Croatia": "克罗地亚",
    "Cuba": "古巴",
    "Czech Republic": "捷克",
    "Democratic Republic of the Congo": "刚果(金)",
    "Denmark": "丹麦",
    "Dominican Republic": "多米尼加",
    "Ecuador": "厄瓜多尔",
    "Egypt": "埃及",
    "El Salvador": "萨尔瓦多",
    "Equatorial Guinea": "赤道几内亚",
    "Estonia": "爱沙尼亚",
    "Ethiopia": "埃塞俄比亚",
    "Fiji": "斐济",
    "Finland": "芬兰",
    "France": "法国",
    "Gabon": "加蓬",
    "Georgia": "格鲁吉亚",
    "Germany": "德国",
    "Ghana": "加纳",
    "Greece": "希腊",
    "Guatemala": "危地马拉",
    "Guinea": "几内亚",
    "Guyana": "圭亚那",
    "Honduras": "洪都拉斯",
    "Hungary": "匈牙利",
    "Iceland": "冰岛",
    "India": "印度",
    "Indonesia": "印度尼西亚",
    "Iran": "伊朗",
    "Iraq": "伊拉克",
    "Ireland": "爱尔兰",
    "Israel": "以色列",
    "Italy": "意大利",
    "Ivory Coast": "科特迪瓦",
    "Jamaica": "牙买加",
    "Japan": "日本",
    "Jordan": "约旦",
    "Kazakhstan": "哈萨克斯坦",
    "Kenya": "肯尼亚",
    "Kosovo": "科索沃",
    "Kyrgyzstan": "吉尔吉斯斯坦",
    "Laos": "老挝",
    "Latvia": "拉脱维亚",
    "Lebanon": "黎巴嫩",
    "Lesotho": "莱索托",
    "Liberia": "利比里亚",
    "Lithuania": "立陶宛",
    "Luxembourg": "卢森堡",
    "Macedonia": "北马其顿",
    "Madagascar": "马达加斯加",
    "Malawi": "马拉维",
    "Malaysia": "马来西亚",
    "Mali": "马里",
    "Mauritania": "毛里塔尼亚",
    "Mauritius": "毛里求斯",
    "Mexico": "墨西哥",
    "Moldova": "摩尔多瓦",
    "Mongolia": "蒙古",
    "Montenegro": "黑山",
    "Morocco": "摩洛哥",
    "Mozambique": "莫桑比克",
    "Myanmar": "缅甸",
    "Namibia": "纳米比亚",
    "Nepal": "尼泊尔",
    "Netherlands": "荷兰",
    "New Zealand": "新西兰",
    "Nicaragua": "尼加拉瓜",
    "Nigeria": "尼日利亚",
    "North Korea": "朝鲜",
    "Norway": "挪威",
    "Pakistan": "巴基斯坦",
    "Panama": "巴拿马",
    "Papua New Guinea": "巴布亚新几内亚",
    "Paraguay": "巴拉圭",
    "Peru": "秘鲁",
    "Philippines": "菲律宾",
    "Poland": "波兰",
    "Portugal": "葡萄牙",
    "Puerto Rico": "波多黎各",
    "Romania": "罗马尼亚",
    "Russia": "俄罗斯",
    "Rwanda": "卢旺达",
    "Senegal": "塞内加尔",
    "Serbia": "塞尔维亚",
    "Sierra Leone": "塞拉利昂",
    "Slovakia": "斯洛伐克",
    "Slovenia": "斯洛文尼亚",
    "South Africa": "南非",
    "South Korea": "韩国",
    "Spain": "西班牙",
    "Sri Lanka": "斯里兰卡",
    "Sudan": "苏丹",
    "Suriname": "苏里南",
    "Swaziland": "斯威士兰",
    "Sweden": "瑞典",
    "Switzerland": "瑞士",
    "Syria": "叙利亚",
    "Taiwan": "中国台湾",
    "Tajikistan": "塔吉克斯坦",
    "Tanzania": "坦桑尼亚",
    "Thailand": "泰国",
    "Togo": "多哥",
    "Tunisia": "突尼斯",
    "Turkey": "土耳其",
    "Turkmenistan": "土库曼斯坦",
    "Uganda": "乌干达",
    "Ukraine": "乌克兰",
    "United Kingdom": "英国",
    "United States of America": "美国",
    "Uruguay": "乌拉圭",
    "Uzbekistan": "乌兹别克斯坦",
    "Venezuela": "委内瑞拉",
    "Vietnam": "越南",
    "Zambia": "赞比亚",
    "Zimbabwe": "津巴布韦",
}

HYDRO_EXACT_ZH: Dict[str, str] = {
    # 全球特大型 & 中亚重点水电站精准译名
    "THREE GORGES": "三峡水电站",
    "THREE GORGES DAM": "三峡水电站",
    "XILUODU": "溪洛渡水电站",
    "XIANGJIABA": "向家坝水电站",
    "BAIHETAN": "白鹤滩水电站",
    "WUDONGDE": "乌东德水电站",
    "GEZHOUBA": "葛洲坝水电站",
    "ERTAN": "二滩水电站",
    "XIAOWAN": "小湾水电站",
    "NUOZHADU": "糯扎渡水电站",
    "LONGPAN": "龙盘水电站",
    "LONGTAN": "龙滩水电站",
    "PUBUGOU": "瀑布沟水电站",
    "JINPING": "锦屏水电站",
    "JINPING-I": "锦屏一级水电站",
    "JINPING-II": "锦屏二级水电站",
    "ITAIPU": "伊泰普水电站",
    "ITAIPU BINACIONAL": "伊泰普水电站",
    "BELO MONTE": "贝洛蒙特水电站",
    "TUCURUI": "图库鲁伊水电站",
    "GURI": "古里水电站",
    "SIMON BOLIVAR": "古里（西蒙·玻利瓦尔）水电站",
    "GRAND COULEE": "大古力水电站",
    "HOOVER": "胡佛水电站",
    "HOOVER DAM": "胡佛水电站",
    "CHIEF JOSEPH": "约瑟夫酋长水电站",
    "SAYANO-SHUSHENSKAYA": "萨彦-舒申斯克水电站",
    "KRASNOYARSK": "克拉斯诺亚尔斯克水电站",
    "BRATSK": "布拉茨克水电站",
    "UST-ILIMSK": "乌斯季伊利姆斯克水电站",
    "BOGUCHANY": "博古恰内水电站",
    "ASWAN HIGH DAM": "阿斯旺高坝水电站",
    "HIGH DAM": "阿斯旺高坝水电站",
    "TARBELA": "塔贝拉水电站",
    "MANGLA": "曼格拉水电站",
    "GHAZI BAROTHA": "加齐·巴罗塔水电站",
    "TEHRI": "特里水电站",
    "BHAKRA": "巴克拉水电站",
    "SARDAR SAROVAR": "萨达尔·萨罗瓦尔水电站",
    "SRISAILAM": "斯里赛拉姆水电站",
    "KOYNA": "科伊纳水电站",
    "NUREK": "努列克水电站",
    "NORAK": "努列克水电站",
    "ROGUN": "罗贡水电站",
    "SANGTUDA 1": "桑格图达1号水电站",
    "SANGTUDA 2": "桑格图达2号水电站",
    "SANGTUDA-1": "桑格图达1号水电站",
    "SANGTUDA-2": "桑格图达2号水电站",
    "KAYRAKKUM": "凯拉库姆水电站",
    "QAYROQQUM": "凯拉库姆水电站",
    "BAIPAZA": "拜帕扎水电站",
    "GOLOVNAYA": "戈洛夫纳亚水电站",
    "SARBAND": "萨尔班德水电站",
    "TOKTOGUL": "托克托古尔水电站",
    "KURPSAI": "库尔普赛水电站",
    "TASH-KUMYR": "塔什库梅尔水电站",
    "SHAMALDY-SAI": "沙马尔德赛水电站",
    "UCH-KURGAN": "乌奇库尔干水电站",
    "AT-BASHI": "阿特巴希水电站",
    "KAMBARATA": "卡姆巴拉塔水电站",
    "KAMBARATA 2": "卡姆巴拉塔2号水电站",
    "CHARVAK": "查尔瓦克水电站",
    "CHORVOQ": "查尔瓦克水电站",
    "FARKHAD": "法尔哈德水电站",
    "TUYAMUYUN": "图亚穆云水电站",
    "ANDIJAN": "安集延水电站",
    "TUPALANG": "图帕朗水电站",
    "HISSARAK": "吉萨拉克水电站",
    "BUKHTARMA": "布赫塔尔马水电站",
    "SHULBINSK": "舒尔宾斯克水电站",
    "UST-KAMENOGORSK": "乌斯季卡缅诺戈尔斯克水电站",
    "KAPSHAGAY": "卡普恰盖水电站",
    "KAPCHAGAI": "卡普恰盖水电站",
    "SHARDARA": "沙尔达拉水电站",
    "CHARDARA": "沙尔达拉水电站",
    "MOINAK": "莫伊纳克水电站",
    "KAJAKI": "卡贾基水电站",
    "MAHIPAR": "马希帕尔水电站",
    "NAGHLU": "纳格鲁水电站",
    "SAROBI": "萨罗比水电站",
    "DAHLAM": "达赫拉水电站",
    "DARUNTA": "达伦塔水电站",
    "SALMA": "萨尔玛水电站",
    "CHURCHILL FALLS": "丘吉尔瀑布水电站",
    "LA GRANDE-2": "拉格朗德2号水电站",
    "ROBERT-BOURASSA": "罗伯特·布拉萨水电站",
    "CAHORA BASSA": "卡奥拉巴萨水电站",
    "KARIBA": "卡里巴水电站",
    "INGA": "英加水电站",
    "MEROWE": "麦洛维水电站",
    "GRAND ETHIOPIAN RENAISSANCE": "复兴大坝水电站",
    "ATATURK": "阿塔图尔克水电站",
    "KARAKAYA": "卡拉卡亚水电站",
    "KEBAN": "凯班水电站",
    "ILISU": "伊利苏水电站",
    "MOSUL": "摩苏尔水电站",
    "HADITHA": "哈迪塞水电站",
    "KARUN 3": "卡伦3号水电站",
    "KARUN 4": "卡伦4号水电站",
    "DEZ": "德兹水电站",
    "YACYRETA": "亚西雷塔水电站",
    "SALTO GRANDE": "大萨尔托水电站",
    "XAYABURI": "沙耶武里水电站",
    "SON LA": "山萝水电站",
    "HOA BINH": "和平水电站",
    "LAI CHAU": "莱州水电站",
    "PA MONG": "帕蒙水电站",
    "BAKUN": "巴贡水电站",
    "MYITSONE": "密松水电站",
    "KUROBE": "黑部水电站",
}

PINYIN_EXTRA_ZH: Dict[str, str] = {
    "XINJIANG": "新疆",
    "AKSU": "阿克苏",
    "TUMUXUKE": "图木舒克",
    "TUMUXIUKE": "图木舒克",
    "KASHI": "喀什",
    "KASHGAR": "喀什",
    "HETIAN": "和田",
    "HOTAN": "和田",
    "YULONGKASHI": "玉龙喀什",
    "KAIDU": "开都",
    "YILI": "伊犁",
    "ILI": "伊犁",
    "MANAS": "玛纳斯",
    "MANASI": "玛纳斯",
    "KUITUN": "奎屯",
    "KUMALAK": "库玛拉克",
    "JILINTAI": "吉林台",
    "CHAHANWUSU": "察汗乌苏",
    "YEERKANG": "叶尔羌",
    "YARKAND": "叶尔羌",
    "TARIM": "塔里木",
    "WULUWATI": "乌鲁瓦提",
    "QIALEGEER": "恰勒格尔",
    "XIABANDI": "下坂地",
    "DASHANKOU": "大山口",
    "SHANKOU": "山口",
    "WENQUAN": "温泉",
    "YAMADU": "雅马渡",
    "SALIKETE": "萨里克特",
    "TALEJESAI": "塔勒德萨依",
    "NILEKE": "尼勒克",
    "LIUSHUGOU": "柳树沟",
    "BOBONA": "波波娜",
    "DAKOU": "大口",
    "TAXISHEKOU": "塔西河口",
    "GUERTU": "古尔图",
    "HONGSHANZUI": "红山嘴",
    "WUYIGUER": "乌伊古尔",
    "SHENGGUOLI": "胜利",
    "SHENGLI": "胜利",
    "KASHKADARYA": "卡什卡达里亚",
    "STAGE": "级",
    "CASCADE": "梯级",
    "FIRST": "一级",
    "SECOND": "二级",
    "THIRD": "三级",
    "FOURTH": "四级",
    "FIFTH": "五级",
    "SIXTH": "六级",
    "UPPER": "上",
    "LOWER": "下",
    "MIDDLE": "中",
    "RIVER": "河",
}

_STRIP_SUFFIX_RE = re.compile(
    r"\b(hydroelectric power plant|hydro power plant|hydroelectric plant|hydroelectric station|"
    r"hydropower plant|hydropower station|hydroelectric|hydropower|power plant|power station|"
    r"generating station|hydro station|hydro plant|hydro|hpp|hes|dam|station|plant)\b",
    re.IGNORECASE,
)


def translate_hydro_name(raw_name: str, country_long: str) -> str:
    if not raw_name:
        return "未命名水电站"
    # 如果本身包含中文字符，直接补全水电站后缀
    if re.search(r"[\u4e00-\u9fff]", raw_name):
        s = raw_name.strip()
        return s if ("水电" in s or "电站" in s) else f"{s}水电站"

    upper = raw_name.strip().upper()
    if upper in HYDRO_EXACT_ZH:
        return HYDRO_EXACT_ZH[upper]

    # 清洗国家后缀与通用水电站词缀
    cleaned = raw_name.strip()
    if country_long and cleaned.lower().endswith(" " + country_long.lower()):
        cleaned = cleaned[: -len(country_long) - 1].strip()
    cleaned_core = _STRIP_SUFFIX_RE.sub(" ", cleaned)
    cleaned_core = re.sub(r"\s+", " ", cleaned_core).strip(" -_,()")
    if not cleaned_core:
        cleaned_core = cleaned

    core_upper = cleaned_core.upper()
    if core_upper in HYDRO_EXACT_ZH:
        return HYDRO_EXACT_ZH[core_upper]
    if core_upper in GRDC_EXACT_DICT:
        return f"{GRDC_EXACT_DICT[core_upper]}水电站"

    tokens = re.split(r"([\s\-/()]+)", cleaned_core)
    out = []
    for tok in tokens:
        if not tok or re.match(r"^[\s\-/()]+$", tok):
            out.append("-" if tok == "-" else ("" if tok.isspace() else tok))
            continue
        t_up = tok.upper()
        if t_up in PINYIN_EXTRA_ZH:
            out.append(PINYIN_EXTRA_ZH[t_up])
        elif t_up in GRDC_EXACT_DICT:
            out.append(GRDC_EXACT_DICT[t_up])
        elif re.match(r"^[0-9]+$", tok):
            out.append(f"{tok}号")
        elif tok.upper() in {"I", "II", "III", "IV"}:
            roman_map = {"I": "一级", "II": "二级", "III": "三级", "IV": "四级"}
            out.append(roman_map[tok.upper()])
        else:
            out.append(transliterate_word(tok))

    zh = "".join(out).strip("-")
    zh = re.sub(r"\s+", "", zh)
    if not zh:
        return f"{raw_name.strip()}水电站"
    if not zh.endswith(("水电站", "电站")):
        zh += "水电站"
    return zh


def _parse_float(v: str) -> Optional[float]:
    if v is None:
        return None
    s = str(v).strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _parse_int(v: str) -> Optional[int]:
    f = _parse_float(v)
    return int(round(f)) if f is not None else None


def _pick_latest_generation(row: dict) -> Tuple[Optional[float], Optional[int], bool]:
    # 优先取实测发电量 (2019 -> 2013)
    for yr in (2019, 2018, 2017, 2016, 2015, 2014, 2013):
        val = _parse_float(row.get(f"generation_gwh_{yr}", ""))
        if val is not None and val >= 0:
            return round(val, 2), yr, False
    # 其次取估算发电量 (2017 -> 2013)
    for yr in (2017, 2016, 2015, 2014, 2013):
        val = _parse_float(row.get(f"estimated_generation_gwh_{yr}", ""))
        if val is not None and val >= 0:
            return round(val, 2), yr, True
    return None, None, False


def main() -> None:
    if not CSV_PATH.exists():
        raise FileNotFoundError(f"Missing CSV: {CSV_PATH}")

    features = []
    with open(CSV_PATH, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            if row.get("primary_fuel") != "Hydro":
                continue
            lat = _parse_float(row.get("latitude", ""))
            lon = _parse_float(row.get("longitude", ""))
            if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
                continue

            cap_mw = _parse_float(row.get("capacity_mw", ""))
            comm_year = _parse_int(row.get("commissioning_year", ""))
            country_code = (row.get("country") or "").strip()
            country_long = (row.get("country_long") or "").strip()
            country_zh = COUNTRY_ZH.get(country_long, country_long or country_code)
            raw_name = (row.get("name") or "").strip()
            name_zh = translate_hydro_name(raw_name, country_long)

            gen_gwh, gen_year, gen_is_est = _pick_latest_generation(row)
            # 收集 2013-2019 序列（用于计算多年平均与展示）
            gen_series = {}
            for yr in range(2013, 2020):
                val = _parse_float(row.get(f"generation_gwh_{yr}", ""))
                if val is not None and val >= 0:
                    gen_series[str(yr)] = round(val, 2)

            util_hours = None
            if cap_mw and cap_mw > 0 and gen_gwh is not None:
                # 年利用小时数 = (GWh * 1000 MWh/GWh) / MW
                util_hours = round((gen_gwh * 1000.0) / cap_mw, 0)

            props = {
                "id": (row.get("gppd_idnr") or f"HYDRO_{len(features)+1}").strip(),
                "name": raw_name,
                "name_zh": name_zh,
                "country": country_long,
                "country_code": country_code,
                "country_zh": country_zh,
                "capacity_mw": round(cap_mw, 2) if cap_mw is not None else None,
                "commissioning_year": comm_year,
                "owner": (row.get("owner") or "").strip(),
                "source": (row.get("source") or "").strip(),
                "url": (row.get("url") or "").strip(),
                "gen_gwh": gen_gwh,
                "gen_year": gen_year,
                "gen_is_est": gen_is_est,
                "util_hours": int(util_hours) if util_hours is not None else None,
                "gen_series": gen_series if gen_series else None,
            }

            features.append({
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [round(lon, 5), round(lat, 5)],
                },
                "properties": props,
            })

    # 按装机容量降序排列，便于大电站在前
    features.sort(key=lambda x: -(x["properties"].get("capacity_mw") or 0))

    geojson = {
        "type": "FeatureCollection",
        "name": "WRI_Global_Hydropower_Plants",
        "features": features,
    }

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(geojson, f, ensure_ascii=False)

    print(f"EXPORTED {len(features)} hydropower plants -> {OUT_PATH} ({OUT_PATH.stat().st_size / 1024 / 1024:.2f} MB)")
    for ft in features[:5]:
        p = ft["properties"]
        print(f"  TOP: {p['name_zh']} ({p['name']}) | {p['country_zh']} | {p['capacity_mw']} MW | {p['gen_gwh']} GWh")


if __name__ == "__main__":
    main()
