#!/usr/bin/env python3
"""
为 wefe_dss_platform/data/grdc_stations.geojson 中的全部 650 个 GRDC 水文站
生成规范中文译名 (name_zh) 与所属河流中文译名 (river_zh)。
优先匹配中亚/俄罗斯/周边权威地名词典，结合工程水文描述词与新华社俄/突厥语地名音节音译表。
"""
import json
import re
from pathlib import Path

GEOJSON_PATH = Path(__file__).resolve().parent.parent / "data" / "grdc_stations.geojson"

# 1. 高频中亚 / 俄罗斯 / 阿富汗 / 巴基斯坦 / 伊朗权威地名与水文站专名词典
EXACT_DICT = {
    "TASH-KURGAN": "塔什库尔干",
    "TASHKURGAN": "塔什库尔干",
    "ZAISAN": "斋桑",
    "ZAYSAN": "斋桑",
    "KAPCHAGAY": "卡普恰盖",
    "KAPSHAGAY": "卡普恰盖",
    "KERKI": "克尔基",
    "ATAMURAT": "阿塔穆拉特",
    "CHARDZHOU": "查尔朱",
    "TURKMENABAT": "土库曼纳巴德",
    "NUKUS": "努库斯",
    "TERMEZ": "铁尔梅兹",
    "TASHKENT": "塔什干",
    "SAMARKAND": "撒马尔罕",
    "BUKHARA": "布哈拉",
    "CHINAZ": "奇纳兹",
    "BEKABAD": "别卡巴德",
    "KHODZHENT": "苦盏",
    "KHUJAND": "苦盏",
    "DUSHANBE": "杜尚别",
    "KHOROG": "霍罗格",
    "NUREK": "努列克",
    "ROGUN": "罗贡",
    "ISFARA": "伊斯法拉",
    "BISHKEK": "比什凯克",
    "NARYN": "纳伦",
    "OSH": "奥什",
    "TOKTOGUL": "托克托古尔",
    "KARAKOL": "卡拉科尔",
    "TALAS": "塔拉斯",
    "ALMATY": "阿拉木图",
    "ALMA-ATA": "阿拉木图",
    "ASTANA": "阿斯塔纳",
    "KARAGANDA": "卡拉干达",
    "PAVLODAR": "巴甫洛达尔",
    "SEMIPALATINSK": "塞米巴拉金斯克",
    "SEMEY": "塞梅伊",
    "UST-KAMENOGORSK": "乌斯季卡缅诺戈尔斯克",
    "OSKEMEN": "厄斯克门",
    "PRIIRTYSHSKOYE": "普里额尔齐斯斯科耶",
    "NIKOLAEVKA": "尼古拉耶夫卡",
    "KYZYLORDA": "克孜勒奥尔达",
    "KZYL-ORDA": "克孜勒奥尔达",
    "KAZALINSK": "卡扎林斯克",
    "SHYMKENT": "奇姆肯特",
    "CHIMKENT": "奇姆肯特",
    "TARAZ": "塔拉兹",
    "DZHAMBUL": "江布尔",
    "ATYRAU": "阿特劳",
    "GURYEV": "古里耶夫",
    "URALSK": "乌拉尔斯克",
    "ORAL": "乌拉尔斯克",
    "AKTOBE": "阿克托别",
    "AKTYUBINSK": "阿克纠宾斯克",
    "KOSTANAY": "科斯塔奈",
    "KUSTANAY": "库斯塔奈",
    "PETROPAVLOVSK": "彼得罗巴甫洛夫斯克",
    "KOKSHETAU": "科克舍套",
    "BALKHASH": "巴尔喀什",
    "BAKANAS": "巴卡纳斯",
    "USHTYUBE": "乌什秋别",
    "USHTOBE": "乌什托别",
    "OMSK": "鄂木斯克",
    "NOVOSIBIRSK": "新西伯利亚",
    "BARNAUL": "巴尔瑙尔",
    "BIYSK": "比斯克",
    "TOMSK": "托木斯克",
    "TOBOLSK": "托博尔斯克",
    "TYUMEN": "秋明",
    "KURGAN": "库尔干",
    "CHELYABINSK": "车里雅宾斯克",
    "YEKATERINBURG": "叶卡捷琳堡",
    "SVERDLOVSK": "斯维尔德洛夫斯克",
    "PERM": "彼尔姆",
    "UFA": "乌法",
    "ORENBURG": "奥伦堡",
    "ORSK": "奥尔斯克",
    "SAMARA": "萨马拉",
    "KUYBYSHEV": "古比雪夫",
    "SARATOV": "萨拉托夫",
    "VOLGOGRAD": "伏尔加格勒",
    "ASTRAKHAN": "阿斯特拉罕",
    "KAZAN": "喀山",
    "KRASNOYARSK": "克拉斯诺亚尔斯克",
    "IRKUTSK": "伊尔库茨克",
    "KEMEROVO": "克麦罗沃",
    "NOVOKUZNETSK": "新库兹涅茨克",
    "ABAKAN": "阿巴坎",
    "KYZYL": "克孜勒",
    "SALEKHARD": "萨列哈尔德",
    "KHANTY-MANSIYSK": "汉特-曼西斯克",
    "SURGUT": "苏尔古特",
    "NIZHNEVARTOVSK": "下瓦尔托夫斯克",
    "KABUL": "喀布尔",
    "KUNDUZ": "昆都士",
    "BAGHLAN": "巴格兰",
    "BALKH": "巴尔赫",
    "HERAT": "赫拉特",
    "KANDAHAR": "坎大哈",
    "JALALABAD": "贾拉拉巴德",
    "MAZAR-I-SHARIF": "马扎里沙里夫",
    "FAIZABAD": "法扎巴德",
    "TALUQAN": "塔卢坎",
    "CHARIKAR": "恰里卡尔",
    "BAMYAN": "巴米扬",
    "ISLAMABAD": "伊斯兰堡",
    "PESHAWAR": "白沙瓦",
    "LAHORE": "拉合尔",
    "MULTAN": "木尔坦",
    "SUKKUR": "苏库尔",
    "ATTOCK": "阿托克",
    "TARBELA": "塔贝拉",
    "MANGLA": "曼格拉",
    "GILGIT": "吉尔吉特",
    "SKARDU": "斯卡杜",
    "CHITRAL": "奇特拉尔",
    "SWAT": "斯瓦特",
    "TEHRAN": "德黑兰",
    "MASHHAD": "马什哈德",
    "ISFAHAN": "伊斯法罕",
    "TABRIZ": "大不里士",
    "AHVAZ": "阿瓦士",
    "SHIRAZ": "设拉子",
    "BAKU": "巴库",
    "TBILISI": "第比利斯",
    "YEREVAN": "埃里温",
    "ULAANBAATAR": "乌兰巴托",
    "KHOVD": "科布多",
    "SRINAGAR": "斯利那加",
    "LEH": "列城",
    "JAMMU": "查谟",
    "ILI": "伊犁",
    "ILE": "伊犁",
    "SYR DARYA": "锡尔河",
    "SYRDARYA": "锡尔河",
    "AMU DARYA": "阿姆河",
    "AMUDARYA": "阿姆河",
    "IRTYSH": "额尔齐斯河",
    "OB": "鄂毕河",
    "VOLGA": "伏尔加河",
    "URAL": "乌拉尔河",
    "TOBOL": "托博尔河",
    "ISHIM": "伊希姆河",
    "CHU": "楚河",
    "CHUY": "楚河",
    "ZERAVSHAN": "泽拉夫尚河",
    "VAKHSH": "瓦赫什河",
    "PANJ": "喷赤河",
    "PYANDZH": "喷赤河",
    "MURGAP": "穆尔加布河",
    "HARI ROD": "哈里鲁德河",
    "INDUS": "印度河",
    "KABUL RIVER": "喀布尔河",
    "JHELUM": "杰赫勒姆河",
    "CHENAB": "杰纳布河",
    "SHABAQTY": "沙巴克特河",
    "ZHAKSY-SARYSU": "扎克瑟萨雷苏河",
    "SARYSU": "萨雷苏河",
    "NURA": "努拉河",
    "TURGAY": "图尔盖河",
    "EMBA": "恩巴河",
    "KARATAL": "卡拉塔尔河",
    "AKSU": "阿克苏河",
    "LEPSY": "列普瑟河",
    "AYAGOZ": "阿亚古兹河",
    "KASHKADARYA": "卡什卡达里亚河",
    "SURKHANDARYA": "苏尔汉河",
    "CHIRCHIK": "奇尔奇克河",
}

# 2. 常见词根/前缀/后缀直接词典
TOKEN_DICT = {
    "UST": "乌斯季",
    "VERKHNE": "上",
    "VERKHNYAYA": "上",
    "VERKHNIY": "上",
    "NIZHNE": "下",
    "NIZHNYAYA": "下",
    "NIZHNIY": "下",
    "SREDNE": "中",
    "NOVO": "新",
    "NOVAYA": "新",
    "NOVYY": "新",
    "STARO": "旧",
    "STARAYA": "旧",
    "BOLSHOY": "大",
    "BOLSHAYA": "大",
    "BOLSHOYE": "大",
    "MALY": "小",
    "MALYY": "小",
    "MALAYA": "小",
    "MALOYE": "小",
    "KRASNO": "红",
    "KRASNY": "红",
    "KRASNAYA": "红",
    "BELO": "白",
    "BELAYA": "白",
    "CHERNO": "黑",
    "KARA": "卡拉",
    "AK": "阿克",
    "KIZIL": "克孜勒",
    "KYZYL": "克孜勒",
    "SARY": "萨雷",
    "KOK": "科克",
    "TASH": "塔什",
    "KENT": "肯特",
    "KURGAN": "库尔干",
    "ABAD": "阿巴德",
    "GRAD": "格勒",
    "GOROD": "戈罗德",
    "PUL": "普勒",
    "QALA": "卡拉",
    "DASHT": "达什特",
    "TANG": "坦吉",
    "TANGI": "坦吉",
    "DARA": "达拉",
    "DARAH": "达拉",
    "TEPA": "铁帕",
    "TEPE": "铁佩",
    "BABA": "巴巴",
    "BALA": "巴拉",
    "SURKH": "苏尔赫",
    "SAFED": "萨菲德",
    "CHAR": "恰尔",
    "DOAB": "多阿布",
    "RABAT": "拉巴特",
    "LANGAR": "兰加尔",
    "SAYAD": "萨亚德",
    "SHAHR": "沙赫尔",
    "KHAN": "汗",
    "KHOJA": "霍贾",
    "SANG": "桑格",
    "BUND": "邦德",
    "HEADWORKS": "渠首枢纽",
    "BARRAGE": "拦河坝",
    "BRIDGE": "大桥",
    "DAM": "大坝",
    "RESERVOIR": "水库",
    "STATION": "站",
    "STA": "站",
    "HPS": "水电站",
    "GES": "水电站",
    "CANAL": "运河",
    "MOUTH": "河口",
    "CONFLUENCE": "汇合口",
    "GORGE": "峡谷",
    "VALLEY": "河谷",
    "VILLAGE": "村",
    "SETTLEMENT": "镇",
    "CITY": "市",
    "POST": "水文站",
    "GAUGE": "水文站",
    "LAKE": "湖",
    "RIVER": "河",
    "CREEK": "溪",
    "SOUTH": "南",
    "NORTH": "北",
    "EAST": "东",
    "WEST": "西",
    "UPPER": "上",
    "LOWER": "下",
    "MIDDLE": "中",
    "NEW": "新",
    "OLD": "旧",
}

# 3. 音节音译表（优先长串匹配）
SYLLABLE_TABLE = [
    ("SHCH", "什"),
    ("SCH", "什"),
    ("TSK", "茨克"),
    ("SKOYE", "斯科耶"),
    ("SKAYA", "斯卡亚"),
    ("SKIY", "斯基"),
    ("SKY", "斯基"),
    ("SK", "斯克"),
    ("GRAD", "格勒"),
    ("BURG", "堡"),
    ("KENT", "肯特"),
    ("ABAD", "阿巴德"),
    ("STAN", "斯坦"),
    ("SHAR", "沙尔"),
    ("CHEV", "切夫"),
    ("SHEV", "舍夫"),
    ("OVSK", "奥夫斯克"),
    ("EVSK", "耶夫斯克"),
    ("OVO", "奥沃"),
    ("EVO", "耶沃"),
    ("INO", "伊诺"),
    ("OYE", "奥耶"),
    ("AYA", "阿亚"),
    ("YY", "伊"),
    ("IY", "伊"),
    ("EY", "耶伊"),
    ("OY", "奥伊"),
    ("AY", "艾"),
    ("UY", "乌伊"),
    ("ZH", "日"),
    ("SH", "什"),
    ("CH", "奇"),
    ("KH", "赫"),
    ("GH", "加"),
    ("TS", "茨"),
    ("DZ", "泽"),
    ("PH", "夫"),
    ("TH", "特"),
    ("QU", "库"),
    ("YA", "亚"),
    ("YE", "耶"),
    ("YO", "约"),
    ("YU", "尤"),
    ("JA", "贾"),
    ("JE", "杰"),
    ("JI", "吉"),
    ("JO", "乔"),
    ("JU", "朱"),
    # 标准辅音+元音音节
    ("BA", "巴"), ("BE", "别"), ("BI", "比"), ("BO", "博"), ("BU", "布"), ("BY", "贝"),
    ("CA", "卡"), ("CE", "采"), ("CI", "齐"), ("CO", "科"), ("CU", "库"), ("CY", "齐"),
    ("DA", "达"), ("DE", "杰"), ("DI", "迪"), ("DO", "多"), ("DU", "杜"), ("DY", "德"),
    ("FA", "法"), ("FE", "费"), ("FI", "菲"), ("FO", "福"), ("FU", "富"), ("FY", "菲"),
    ("GA", "加"), ("GE", "格"), ("GI", "吉"), ("GO", "戈"), ("GU", "古"), ("GY", "格"),
    ("HA", "哈"), ("HE", "赫"), ("HI", "希"), ("HO", "霍"), ("HU", "胡"), ("HY", "希"),
    ("KA", "卡"), ("KE", "克"), ("KI", "基"), ("KO", "科"), ("KU", "库"), ("KY", "克"),
    ("LA", "拉"), ("LE", "列"), ("LI", "利"), ("LO", "洛"), ("LU", "卢"), ("LY", "雷"),
    ("MA", "马"), ("ME", "梅"), ("MI", "米"), ("MO", "莫"), ("MU", "穆"), ("MY", "梅"),
    ("NA", "纳"), ("NE", "涅"), ("NI", "尼"), ("NO", "诺"), ("NU", "努"), ("NY", "内"),
    ("PA", "帕"), ("PE", "佩"), ("PI", "皮"), ("PO", "波"), ("PU", "普"), ("PY", "佩"),
    ("QA", "卡"), ("QE", "克"), ("QI", "奇"), ("QO", "科"), ("QU", "库"),
    ("RA", "拉"), ("RE", "列"), ("RI", "里"), ("RO", "罗"), ("RU", "鲁"), ("RY", "雷"),
    ("SA", "萨"), ("SE", "谢"), ("SI", "西"), ("SO", "索"), ("SU", "苏"), ("SY", "瑟"),
    ("TA", "塔"), ("TE", "特"), ("TI", "蒂"), ("TO", "托"), ("TU", "图"), ("TY", "特"),
    ("VA", "瓦"), ("VE", "韦"), ("VI", "维"), ("VO", "沃"), ("VU", "武"), ("VY", "维"),
    ("WA", "瓦"), ("WE", "韦"), ("WI", "维"), ("WO", "沃"), ("WU", "乌"), ("WY", "维"),
    ("ZA", "扎"), ("ZE", "泽"), ("ZI", "齐"), ("ZO", "佐"), ("ZU", "祖"), ("ZY", "济"),
    # 常见尾辅音与双元音
    ("AU", "奥"), ("OU", "乌"), ("AI", "艾"), ("EI", "埃"), ("OI", "奥伊"), ("UI", "乌伊"),
    ("AN", "安"), ("EN", "恩"), ("IN", "因"), ("ON", "翁"), ("UN", "温"),
    ("AR", "阿尔"), ("ER", "埃尔"), ("IR", "伊尔"), ("OR", "奥尔"), ("UR", "乌尔"),
    ("AL", "阿尔"), ("EL", "埃尔"), ("IL", "伊尔"), ("OL", "奥尔"), ("UL", "乌尔"),
    ("OV", "奥夫"), ("EV", "耶夫"), ("IV", "伊夫"),
    # 单字母兜底
    ("A", "阿"), ("E", "埃"), ("I", "伊"), ("O", "奥"), ("U", "乌"), ("Y", "伊"),
    ("B", "布"), ("C", "克"), ("D", "德"), ("F", "夫"), ("G", "格"), ("H", "赫"),
    ("J", "季"), ("K", "克"), ("L", "尔"), ("M", "姆"), ("N", "恩"), ("P", "普"),
    ("Q", "克"), ("R", "尔"), ("S", "斯"), ("T", "特"), ("V", "夫"), ("W", "瓦"),
    ("X", "克斯"), ("Z", "兹"),
]


def transliterate_word(word: str) -> str:
    w = word.strip().upper()
    if not w:
        return ""
    if w in EXACT_DICT:
        return EXACT_DICT[w]
    if w in TOKEN_DICT:
        return TOKEN_DICT[w]
    if w.isdigit():
        return w
    # 处理如 NO189 / N12
    m_no = re.match(r"^NO\.?(\d+)$", w)
    if m_no:
        return f"{m_no.group(1)}号"

    # 音节贪心匹配
    out = []
    i = 0
    n = len(w)
    while i < n:
        ch = w[i]
        if not ch.isalpha():
            i += 1
            continue
        matched = False
        for pat, zh in SYLLABLE_TABLE:
            if w.startswith(pat, i):
                out.append(zh)
                i += len(pat)
                matched = True
                break
        if not matched:
            i += 1
    res = "".join(out)
    # 清理连续重复的极短音节（如 尔尔 -> 尔）
    res = re.sub(r"([尔斯斯克特德恩姆])\1+", r"\1", res)
    return res


def translate_place_phrase(raw: str) -> str:
    if not raw:
        return ""
    s = re.sub(r"\s+", " ", raw.strip()).upper()
    if s in EXACT_DICT:
        return EXACT_DICT[s]

    # 处理 "164 KM ABOVE THE KAPCHAGAY HYDROELECTRIC POWER STA" 等相对位置句式
    m_rel = re.match(
        r"^(\d+(?:\.\d+)?)\s*KM\s+(ABOVE|BELOW|UPSTREAM|DOWNSTREAM)(?:\s+OF)?(?:\s+THE)?\s+(.+)$",
        s,
    )
    if m_rel:
        dist, rel, target = m_rel.groups()
        rel_zh = "上游" if rel in ("ABOVE", "UPSTREAM") else "下游"
        target_zh = translate_place_phrase(target)
        return f"{target_zh}{rel_zh}{dist}公里"

    m_rel2 = re.match(r"^(ABOVE|BELOW|NEAR|AT)\s+(?:THE\s+)?(.+)$", s)
    if m_rel2:
        rel, target = m_rel2.groups()
        target_zh = translate_place_phrase(target)
        if rel == "ABOVE":
            return f"{target_zh}上游"
        if rel == "BELOW":
            return f"{target_zh}下游"
        if rel == "NEAR":
            return f"{target_zh}附近"
        return target_zh

    # 替换完整水文工程短语
    s = s.replace("HYDROELECTRIC POWER STATION", " HPS ")
    s = s.replace("HYDROELECTRIC POWER STA", " HPS ")
    s = s.replace("HYDRO-ELECTRIC POWER STA", " HPS ")
    s = s.replace("POWER STATION", " HPS ")
    s = s.replace("JUNCTION NO", " JUNCTION NO")
    s = re.sub(r"\bTHE\b|\bOF\b|\bIN\b|\bON\b|\bI\b|\bYE\b", " ", s)

    # 特殊句式：JUNCTION NO189 -> 189号节点站
    m_junc = re.match(r"^JUNCTION\s+NO\.?\s*(\d+)$", s.strip())
    if m_junc:
        return f"{m_junc.group(1)}号节点站"

    # 去掉括号内次要信息，主干和括号分别翻译
    m_par = re.match(r"^([^\(]+?)\s*\(([^\)]+)\)\s*$", s)
    if m_par:
        main_zh = translate_place_phrase(m_par.group(1))
        sub_zh = translate_place_phrase(m_par.group(2))
        return f"{main_zh}·{sub_zh}" if sub_zh else main_zh

    # 按空格/连字符切词，先尝试整段词典
    tokens = [t for t in re.split(r"[\s\-_/.,]+", s) if t]
    if not tokens:
        return ""

    # 合并检查 2-gram 词典
    zh_parts = []
    i = 0
    while i < len(tokens):
        if i + 1 < len(tokens):
            pair = f"{tokens[i]} {tokens[i+1]}"
            pair_dash = f"{tokens[i]}-{tokens[i+1]}"
            if pair in EXACT_DICT:
                zh_parts.append(EXACT_DICT[pair])
                i += 2
                continue
            if pair_dash in EXACT_DICT:
                zh_parts.append(EXACT_DICT[pair_dash])
                i += 2
                continue
        zh_parts.append(transliterate_word(tokens[i]))
        i += 1

    res = "".join(zh_parts)
    res = re.sub(r"河{2,}", "河", res)
    return res


def main():
    with open(GEOJSON_PATH, "r", encoding="utf-8") as f:
        gj = json.load(f)

    feats = gj.get("features", [])
    for feat in feats:
        p = feat.get("properties", {})
        en_name = p.get("station_en") or p.get("name") or ""
        en_river = p.get("river") or ""
        p["name_zh"] = translate_place_phrase(en_name)
        if en_river:
            p["river_zh"] = translate_place_phrase(en_river)

    with open(GEOJSON_PATH, "w", encoding="utf-8") as f:
        json.dump(gj, f, ensure_ascii=False, separators=(",", ":"))

    print(f"Translated {len(feats)} GRDC stations -> {GEOJSON_PATH}")
    # 抽样检查典型站点
    check_ids = {"2516590", "2311545", "2314020", "2315010", "2311010", "2909150", "2217102"}
    for feat in feats:
        p = feat["properties"]
        if str(p.get("grdc_no")) in check_ids:
            print(f"  #{p['grdc_no']} | {p['name']} -> {p['name_zh']} | river: {p.get('river')} -> {p.get('river_zh')}")


if __name__ == "__main__":
    main()
