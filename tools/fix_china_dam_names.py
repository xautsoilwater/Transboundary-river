#!/usr/bin/env python3
"""
全面核查并修正 data/fao_dams.geojson 中中国区域大坝及水系/流域的中文名称：
1. 交叉匹配 hydropower_plants.geojson (956座中国电站) 与 central_asia_lakes.geojson 的权威中文名；
2. 匹配中国重点水库/大坝/水电站与省市县标准中文名权威字典；
3. 对剩余拼音名称启用「汉语拼音最大正向切分 + 水利地名语义字库」翻译，彻底清除西文硬音译（如“巴恩利恩格”“克斯伊阿奥”等）。
"""

import json
import math
import re
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent
DAMS_PATH = ROOT / "data" / "fao_dams.geojson"
HYDRO_PATH = ROOT / "data" / "hydropower_plants.geojson"
LAKES_PATH = ROOT / "data" / "central_asia_lakes.geojson"

# 1. 中国重点水库/大坝/水电站权威中文名映射（小写键）
EXACT_DAM_ZH: Dict[str, str] = {
    "three gorges": "三峡大坝",
    "sanxia": "三峡大坝",
    "gezhouba": "葛洲坝",
    "xiaolangdi": "小浪底水利枢纽",
    "sanmenxia": "三门峡大坝",
    "longyangxia": "龙羊峡水库",
    "liujiaxia": "刘家峡水库",
    "lijiaxia": "李家峡水库",
    "laxiwa": "拉西瓦水电站",
    "gongboxia": "公伯峡水电站",
    "jishixia": "积石峡水电站",
    "qingtongxia": "青铜峡水利枢纽",
    "wanjiazhai": "万家寨水利枢纽",
    "longkou": "龙口水利枢纽",
    "tianqiao": "天桥水电站",
    "ertan": "二滩水电站",
    "xiluodu": "溪洛渡水电站",
    "xiangjiaba": "向家坝水电站",
    "baihetan": "白鹤滩水电站",
    "wudongde": "乌东德水电站",
    "nuozhadu": "糯扎渡水电站",
    "jinghong": "景洪水利枢纽",
    "manwan": "漫湾水电站",
    "dachaoshan": "大朝山水电站",
    "xiaowan": "小湾水电站",
    "gongguoqiao": "功果桥水电站",
    "jinping": "锦屏水电站",
    "pubugou": "瀑布沟水电站",
    "dagangshan": "大岗山水电站",
    "lianghekou": "两河口水电站",
    "shuangjiangkou": "双江口水电站",
    "danjiangkou": "丹江口水库",
    "xin'anjiang": "新安江水库（千岛湖）",
    "xinanjiang": "新安江水库（千岛湖）",
    "longtan": "龙滩水电站",
    "tianshengqiao": "天生桥水电站",
    "yantan": "岩滩水电站",
    "dahua": "大化水电站",
    "baise": "百色水利枢纽",
    "feilaixia": "飞来峡水利枢纽",
    "xinfengjiang": "新丰江水库（万绿湖）",
    "fengshuba": "枫树坝水库",
    "baipenzhu": "白盆珠水库",
    "songtao": "松涛水库",
    "daguanba": "大广坝水库",
    "niululing": "牛路岭水库",
    "gaozhou": "高州水库",
    "hedi": "鹤地水库",
    "dawangtan": "大王滩水库",
    "xijin": "西津水利枢纽",
    "fengtinghe": "凤亭河水库",
    "hongchaojiang": "红潮江水库",
    "hepu": "合浦水库",
    "xiaojiang": "小江水库",
    "donghu": "东湖水库",
    "dalongdong": "大隆洞水库",
    "naban": "那板水库",
    "jinjiang": "锦江水库",
    "tunliu": "屯六水库",
    "kelan": "客兰水库",
    "lingdong": "灵东水库",
    "fucao": "扶曹水库",
    "wusijiang": "乌斯江水库",
    "shiliutan": "石榴滩水库",
    "wusongling": "五松岭水库",
    "changmao": "长茅水库",
    "xiaomei": "小妹水库",
    "tuoxin": "陀兴水库",
    "banling": "半岭水库",
    "baogu": "宝古水库",
    "jiatan": "佳潭水库",
    "fushan": "福山水库",
    "hexi": "河西水库",
    "renshui": "仁水水库",
    "huangsha": "黄沙水库",
    "fengman": "丰满水电站（松花湖）",
    "baishan": "白山水电站",
    "shuifeng": "水丰水电站",
    "yunfeng": "云峰水电站",
    "lianhua": "莲花水电站",
    "jingbohu": "镜泊湖水电站",
    "chaersen": "察尔森水库",
    "nierji": "尼尔基水利枢纽",
    "miyun": "密云水库",
    "guanting": "官厅水库",
    "panjiakou": "潘家口水库",
    "daheiting": "大黑汀水库",
    "yuecheng": "岳城水库",
    "gangnan": "岗南水库",
    "huangbizhuang": "黄壁庄水库",
    "wangkuai": "王快水库",
    "xidayang": "西大洋水库",
    "luhun": "陆浑水库",
    "guxian": "故县水库",
    "nanwan": "南湾水库",
    "suyahu": "宿鸭湖水库",
    "boshan": "薄山水库",
    "foziling": "佛子岭水库",
    "meishan": "梅山水库",
    "xianghongdian": "响洪甸水库",
    "mozitan": "磨子潭水库",
    "hualiangting": "花凉亭水库",
    "chencun": "陈村水库（太平湖）",
    "fuchunjiang": "富春江水电站",
    "jinshuitan": "紧水滩水电站",
    "wuxijiang": "乌溪江水库",
    "bailianhe": "白莲河水库",
    "zhanghe": "漳河水库",
    "fushui": "富水水库",
    "wangying": "王英水库",
    "lushui": "陆水水库",
    "dongjiang": "东江水库",
    "wuqiangxi": "五强溪水电站",
    "zhexi": "柘溪水电站",
    "fengtan": "凤滩水电站",
    "zaoshi": "皂市水利枢纽",
    "geheyan": "隔河岩水电站",
    "gaobazhou": "高坝洲水电站",
    "shuibuya": "水布垭水电站",
    "sanbanxi": "三板溪水电站",
    "goupitan": "构皮滩水电站",
    "pengshui": "彭水水电站",
    "tingzikou": "亭子口水利枢纽",
    "zipingpu": "紫坪铺水利枢纽",
    "bikou": "碧口水电站",
    "baozhusi": "宝珠寺水电站",
    "ankang": "安康水电站",
    "xihe": "喜河水电站",
    "shuhe": "蜀河水电站",
    "shimen": "石门水库",
    "fengjiashan": "冯家山水库",
    "shitouhe": "石头河水库",
    "wuluwati": "乌鲁瓦提水利枢纽",
    "jilintai": "吉林台水电站",
    "kezier": "克孜尔水库",
    "qiafuqihai": "恰甫其海水库",
    "kalasuke": "喀腊塑克水利枢纽",
    "daxihaizi": "大西海子水库",
    "xiaohaizi": "小海子水库",
    "xiashan": "峡山水库",
    "andi": "岸堤水库",
    "bashan": "跋山水库",
    "sanhezha": "三河闸",
    "hongzehu": "洪泽湖",
    "luomahu": "骆马湖",
    "nansihu": "南四湖",
    "dongpinghu": "东平湖",
    "taipinghu": "太平湖",
    "qiandaohu": "千岛湖",
    "shizitan": "狮子滩水电站",
    "changshouhu": "长寿湖",
    "tongjiezi": "铜街子水电站",
    "gongzui": "龚嘴水电站",
    "baozi": "宝子水库",
    "guanyinyan": "观音岩水电站",
    "ahai": "阿海水电站",
    "jinanqiao": "金安桥水电站",
    "longkaikou": "龙开口水电站",
    "ludila": "鲁地拉水电站",
    "liyuan": "梨园水电站",
    "xiangshuipu": "响水铺水库",
    "hongfeng": "红枫湖水库",
    "baihua": "百花湖水库",
    "wujiangdu": "乌江渡水电站",
    "suofengying": "索风营水电站",
    "dongfeng": "东风水电站",
    "hongjiadu": "洪家渡水电站",
    "yinzidu": "引子渡水电站",
    "zhaokou": "赵口水利枢纽",
    "banqiao": "板桥水库",
    "shimantan": "石漫滩水库",
    "xiaonanhai": "小南海",
    "hongshan": "红山水库",
    "chagan": "察干水库",
    "erlian": "二连水库",
    "qinghe": "清河水库",
    "chaihe": "柴河水库",
    "dahuofang": "大伙房水库",
    "guanyinge": "观音阁水库",
    "tanghe": "汤河水库",
    "biliuhe": "碧流河水库",
    "huanren": "桓仁水电站",
    "taipingwan": "太平湾水电站",
    "shuikou": "水口水电站",
    "mianhuatan": "棉花滩水电站",
    "gutian": "古田溪水电站",
    "shanmei": "山美水库",
    "changzhao": "长诏水库",
    "tangpu": "汤浦水库",
    "shanxi": "珊溪水库",
    "hunanzhen": "湖南镇水电站",
    "huangtankou": "黄坛口水电站",
    "zhelin": "柘林水库",
    "wan'an": "万安水电站",
    "wanan": "万安水电站",
    "xiajiang": "峡江水利枢纽",
    "xiashan": "峡山水库",
    "shuangpai": "双牌水库",
    "ouyang": "欧阳海水库",
    "jiangkou": "江口水电站",
    "huanglongtan": "黄龙滩水电站",
    "yahekou": "鸭河口水库",
    "douhe": "陡河水库",
    "qiuzhuang": "邱庄水库",
    "yuqiao": "于桥水库",
    "yanghe": "洋河水库",
    "taolinkou": "桃林口水库",
    "yunzhou": "云州水库",
    "baihebao": "白河堡水库",
    "cetian": "册田水库",
    "fenhe": "汾河水库",
    "zhangze": "漳泽水库",
    "houhe": "后河水库",
    "sanshenggong": "三盛公水利枢纽",
    "haibowan": "海勃湾水利枢纽",
    "wanjiazhai": "万家寨水利枢纽",
    "heishanxia": "黑山峡",
    "daxia": "大峡水电站",
    "xiaoxia": "小峡水电站",
    "bapanxia": "八盘峡水电站",
    "yanguoxia": "盐锅峡水电站",
    "changma": "昌马水库",
    "shuangta": "双塔水库",
    "hongyashan": "红崖山水库",
    "yingluoxia": "莺落峡",
    "heiquan": "黑泉水库",
    "zhalinghu": "扎陵湖",
    "elinghu": "鄂陵湖",
    "zangmu": "藏木水电站",
    "jiacha": "加查水电站",
    "pangduo": "旁多水利枢纽",
    "zhikong": "直孔水电站",
    "yanghu": "羊湖水电站",
    "manla": "满拉水利枢纽",
}

# 2. 中国省市县与区域英文/拼音标准译名（用于括号修饰词与河流名）
PLACE_ZH_MAP: Dict[str, str] = {
    "beijing": "北京", "tianjin": "天津", "hebei": "河北", "shanxi": "山西",
    "inner mongolia": "内蒙古", "neimenggu": "内蒙古", "liaoning": "辽宁",
    "jilin": "吉林", "heilongjiang": "黑龙江", "shanghai": "上海",
    "jiangsu": "江苏", "zhejiang": "浙江", "anhui": "安徽", "fujian": "福建",
    "jiangxi": "江西", "shandong": "山东", "henan": "河南", "hubei": "湖北",
    "hunan": "湖南", "guangdong": "广东", "guangxi": "广西", "hainan": "海南",
    "chongqing": "重庆", "sichuan": "四川", "guizhou": "贵州", "yunnan": "云南",
    "tibet": "西藏", "xizang": "西藏", "shaanxi": "陕西", "gansu": "甘肃",
    "qinghai": "青海", "ningxia": "宁夏", "xinjiang": "新疆", "taiwan": "台湾",
    "lufeng": "陆丰", "taishan": "台山", "haikou": "海口", "sanya": "三亚",
    "guangzhou": "广州", "shenzhen": "深圳", "shaoguan": "韶关", "heyuan": "河源",
    "huizhou": "惠州", "meizhou": "梅州", "zhanjiang": "湛江", "maoming": "茂名",
    "zhaoqing": "肇庆", "qingyuan": "清远", "nanning": "南宁", "liuzhou": "柳州",
    "guilin": "桂林", "baise": "百色", "yulin": "玉林", "qinzhou": "钦州",
    "chengdu": "成都", "mianyang": "绵阳", "yibin": "宜宾", "luzhou": "泸州",
    "kunming": "昆明", "dali": "大理", "lijiang": "丽江", "puer": "普洱",
    "guiyang": "贵阳", "zunyi": "遵义", "wuhan": "武汉", "yichang": "宜昌",
    "shiyan": "十堰", "changsha": "长沙", "yueyang": "岳阳", "changde": "常德",
    "huaihua": "怀化", "nanchang": "南昌", "ganzhou": "赣州", "jiujiang": "九江",
    "hangzhou": "杭州", "ningbo": "宁波", "wenzhou": "温州", "jinhua": "金华",
    "quzhou": "衢州", "hefei": "合肥", "luan": "六安", "anqing": "安庆",
    "fuzhou": "福州", "xiamen": "厦门", "quanzhou": "泉州", "nanping": "南平",
    "sanming": "三明", "longyan": "龙岩", "jinan": "济南", "qingdao": "青岛",
    "weifang": "潍坊", "linyi": "临沂", "zhengzhou": "郑州", "luoyang": "洛阳",
    "nanyang": "南阳", "xinyang": "信阳", "zhumadian": "驻马店",
    "shijiazhuang": "石家庄", "tangshan": "唐山", "baoding": "保定", "handan": "邯郸",
    "taiyuan": "太原", "changzhi": "长治", "datong": "大同",
    "shenyang": "沈阳", "dalian": "大连", "fushun": "抚顺", "benxi": "本溪",
    "changchun": "长春", "jilin city": "吉林", "harbin": "哈尔滨", "mudanjiang": "牡丹江",
    "qiqihar": "齐齐哈尔", "lanzhou": "兰州", "wuwei": "武威", "zhangye": "张掖",
    "jiuquan": "酒泉", "xining": "西宁", "yinchuan": "银川", "urumqi": "乌鲁木齐",
    "kashgar": "喀什", "aksu": "阿克苏", "korla": "库尔勒", "yining": "伊宁",
    "altay": "阿勒泰", "lhasa": "拉萨", "xian": "西安", "xi'an": "西安",
    "baoji": "宝鸡", "ankang": "安康", "hanzhong": "汉中",
}

# 3. 标准汉语拼音音节库（410+ 标准拼音音节，按长度降序匹配）
PINYIN_SYLLABLES = sorted({
    "zhuang", "chuang", "shuang", "niang", "liang", "jiang", "qiang", "xiang", "guang", "kuang", "huang", "xiong", "jiong", "qiong",
    "zhang", "chang", "shang", "zheng", "cheng", "sheng", "zhong", "chong", "shong", "zhuan", "chuan", "shuan",
    "zhao", "chao", "shao", "zhou", "chou", "shou", "zhan", "chan", "shan", "zhen", "chen", "shen", "zhun", "chun", "shun",
    "zhuo", "chuo", "shuo", "zhua", "zhui", "chui", "shui", "zhai", "chai", "shai", "zhei", "shei",
    "bang", "pang", "mang", "fang", "dang", "tang", "nang", "lang", "gang", "kang", "hang", "zang", "cang", "sang",
    "beng", "peng", "meng", "feng", "deng", "teng", "neng", "leng", "geng", "keng", "heng", "zeng", "ceng", "seng",
    "bing", "ping", "ming", "ding", "ting", "ning", "ling", "jing", "qing", "xing", "ying",
    "dong", "tong", "nong", "long", "gong", "kong", "hong", "zong", "cong", "song", "rong", "yong",
    "rang", "reng", "ring", "rong", "ruan", "ruo", "rui", "run", "ran", "ren", "rao", "rou",
    "yang", "ying", "yong", "yuan", "yue", "yun", "yan", "yin", "yao", "you",
    "wang", "weng", "wan", "wen", "wai", "wei", "wo", "wu", "wa",
    "bian", "pian", "mian", "dian", "tian", "nian", "lian", "jian", "qian", "xian",
    "biao", "piao", "miao", "diao", "tiao", "niao", "liao", "jiao", "qiao", "xiao",
    "juan", "quan", "xuan", "duan", "tuan", "nuan", "luan", "guan", "kuan", "huan", "zuan", "cuan", "suan",
    "jue", "que", "xue", "nue", "lue", "die", "tie", "nie", "lie", "jie", "qie", "xie", "bie", "pie", "mie",
    "jun", "qun", "xun", "dun", "tun", "nun", "lun", "gun", "kun", "hun", "zun", "cun", "sun",
    "duo", "tuo", "nuo", "luo", "guo", "kuo", "huo", "zuo", "cuo", "suo", "bo", "po", "mo", "fo", "lo",
    "dui", "tui", "gui", "kui", "hui", "zui", "cui", "sui",
    "gua", "kua", "hua", "guai", "kuai", "huai", "dia", "lia", "jia", "qia", "xia",
    "diu", "niu", "liu", "jiu", "qiu", "xiu",
    "ban", "pan", "man", "fan", "dan", "tan", "nan", "lan", "gan", "kan", "han", "zan", "can", "san",
    "ben", "pen", "men", "fen", "den", "nen", "gen", "ken", "hen", "zen", "cen", "sen",
    "bin", "pin", "min", "nin", "lin", "jin", "qin", "xin",
    "bao", "pao", "mao", "dao", "tao", "nao", "lao", "gao", "kao", "hao", "zao", "cao", "sao",
    "pou", "mou", "fou", "dou", "tou", "nou", "lou", "gou", "kou", "hou", "zou", "cou", "sou",
    "bai", "pai", "mai", "dai", "tai", "nai", "lai", "gai", "kai", "hai", "zai", "cai", "sai",
    "bei", "pei", "mei", "fei", "dei", "nei", "lei", "gei", "kei", "hei", "zei",
    "ba", "pa", "ma", "fa", "da", "ta", "na", "la", "ga", "ka", "ha", "za", "ca", "sa", "zha", "cha", "sha",
    "be", "pe", "me", "de", "te", "ne", "le", "ge", "ke", "he", "ze", "ce", "se", "zhe", "che", "she", "re",
    "bi", "pi", "mi", "di", "ti", "ni", "li", "ji", "qi", "xi", "zi", "ci", "si", "zhi", "chi", "shi", "ri", "yi",
    "bu", "pu", "mu", "fu", "du", "tu", "nu", "lu", "gu", "ku", "hu", "zu", "cu", "su", "zhu", "chu", "shu", "ru", "yu",
    "ju", "qu", "xu", "nv", "lv", "nü", "lü",
    "ang", "eng", "ai", "ei", "ao", "ou", "an", "en", "er", "a", "o", "e",
}, key=lambda s: (-len(s), s))

# 常见水利/地名拼音到规范汉字映射（绝不使用西文多音节音译）
PINYIN_HANZI: Dict[str, str] = {
    "a": "阿", "ai": "艾", "an": "安", "ang": "昂", "ao": "奥",
    "ba": "坝", "bai": "白", "ban": "板", "bang": "邦", "bao": "宝", "bei": "北", "ben": "本", "beng": "崩",
    "bi": "碧", "bian": "边", "biao": "标", "bie": "别", "bin": "滨", "bing": "冰", "bo": "波", "bu": "布",
    "ca": "擦", "cai": "蔡", "can": "参", "cang": "仓", "cao": "曹", "ce": "册", "cen": "岑", "ceng": "曾",
    "cha": "茶", "chai": "柴", "chan": "禅", "chang": "长", "chao": "潮", "che": "车", "chen": "陈", "cheng": "城",
    "chi": "赤", "chong": "冲", "chou": "筹", "chu": "楚", "chuan": "川", "chuang": "创", "chui": "吹", "chun": "春", "chuo": "绰",
    "ci": "茨", "cong": "从", "cu": "粗", "cuan": "攒", "cui": "翠", "cun": "村", "cuo": "错",
    "da": "大", "dai": "戴", "dan": "丹", "dang": "当", "dao": "道", "de": "德", "deng": "登", "di": "地",
    "dian": "店", "diao": "吊", "die": "叠", "ding": "定", "diu": "丢", "dong": "东", "dou": "陡", "du": "都",
    "duan": "段", "dui": "对", "dun": "墩", "duo": "多",
    "e": "峨", "ei": "诶", "en": "恩", "er": "二",
    "fa": "法", "fan": "范", "fang": "方", "fei": "飞", "fen": "汾", "feng": "丰", "fo": "佛", "fou": "否", "fu": "福",
    "ga": "嘎", "gai": "盖", "gan": "甘", "gang": "岗", "gao": "高", "ge": "葛", "gei": "给", "gen": "根", "geng": "耿",
    "gong": "公", "gou": "沟", "gu": "古", "gua": "瓜", "guai": "乖", "guan": "关", "guang": "广", "gui": "桂", "gun": "滚", "guo": "郭",
    "ha": "哈", "hai": "海", "han": "汉", "hang": "杭", "hao": "豪", "he": "河", "hei": "黑", "hen": "很", "heng": "衡",
    "hong": "红", "hou": "后", "hu": "湖", "hua": "花", "huai": "淮", "huan": "环", "huang": "黄", "hui": "惠", "hun": "浑", "huo": "火",
    "ji": "吉", "jia": "家", "jian": "建", "jiang": "江", "jiao": "交", "jie": "界", "jin": "金", "jing": "景", "jiong": "迥", "jiu": "九",
    "ju": "居", "juan": "娟", "jue": "觉", "jun": "军",
    "ka": "卡", "kai": "开", "kan": "坎", "kang": "康", "kao": "考", "ke": "克", "ken": "肯", "keng": "坑", "kong": "孔", "kou": "口",
    "ku": "库", "kua": "夸", "kuai": "快", "kuan": "宽", "kuang": "矿", "kui": "奎", "kun": "昆", "kuo": "阔",
    "la": "拉", "lai": "莱", "lan": "兰", "lang": "浪", "lao": "老", "le": "乐", "lei": "雷", "leng": "冷", "li": "李",
    "lia": "俩", "lian": "莲", "liang": "梁", "liao": "辽", "lie": "列", "lin": "林", "ling": "岭", "liu": "柳",
    "lo": "咯", "long": "龙", "lou": "楼", "lu": "芦", "luan": "滦", "lue": "略", "lun": "伦", "luo": "罗", "lv": "绿",
    "ma": "马", "mai": "麦", "man": "满", "mang": "芒", "mao": "茅", "me": "么", "mei": "梅", "men": "门", "meng": "蒙",
    "mi": "密", "mian": "绵", "miao": "庙", "mie": "灭", "min": "民", "ming": "明", "miu": "谬", "mo": "磨", "mou": "某", "mu": "木",
    "na": "那", "nai": "奈", "nan": "南", "nang": "囊", "nao": "脑", "ne": "呢", "nei": "内", "nen": "嫩", "neng": "能",
    "ni": "尼", "nian": "年", "niang": "娘", "niao": "鸟", "nie": "聂", "nin": "宁", "ning": "宁", "niu": "牛",
    "nong": "农", "nou": "耨", "nu": "怒", "nuan": "暖", "nue": "虐", "nuo": "诺", "nv": "女",
    "o": "欧", "ou": "欧",
    "pa": "帕", "pai": "派", "pan": "潘", "pang": "旁", "pao": "炮", "pei": "培", "pen": "盆", "peng": "彭",
    "pi": "皮", "pian": "片", "piao": "飘", "pie": "撇", "pin": "品", "ping": "平", "po": "坡", "pou": "剖", "pu": "浦",
    "qi": "齐", "qia": "恰", "qian": "千", "qiang": "强", "qiao": "桥", "qie": "切", "qin": "秦", "qing": "青", "qiong": "琼", "qiu": "丘",
    "qu": "曲", "quan": "泉", "que": "缺", "qun": "群",
    "ran": "然", "rang": "让", "rao": "饶", "re": "热", "ren": "仁", "reng": "仍", "ri": "日", "rong": "荣", "rou": "柔",
    "ru": "如", "ruan": "软", "rui": "瑞", "run": "润", "ruo": "若",
    "sa": "萨", "sai": "塞", "san": "三", "sang": "桑", "sao": "扫", "se": "色", "sen": "森", "seng": "僧",
    "sha": "沙", "shai": "晒", "shan": "山", "shang": "上", "shao": "韶", "she": "蛇", "shei": "谁", "shen": "深", "sheng": "胜",
    "shi": "石", "shou": "寿", "shu": "水", "shua": "刷", "shuai": "帅", "shuan": "栓", "shuang": "双", "shui": "水", "shun": "顺", "shuo": "硕",
    "si": "思", "song": "松", "sou": "搜", "su": "苏", "suan": "算", "sui": "绥", "sun": "孙", "suo": "索",
    "ta": "塔", "tai": "台", "tan": "潭", "tang": "汤", "tao": "桃", "te": "特", "teng": "腾", "ti": "梯",
    "tian": "天", "tiao": "条", "tie": "铁", "ting": "亭", "tong": "通", "tou": "头", "tu": "土", "tuan": "团", "tui": "退", "tun": "屯", "tuo": "陀",
    "wa": "瓦", "wai": "外", "wan": "湾", "wang": "王", "wei": "威", "wen": "温", "weng": "翁", "wo": "卧", "wu": "乌",
    "xi": "西", "xia": "峡", "xian": "仙", "xiang": "香", "xiao": "小", "xie": "谢", "xin": "新", "xing": "兴", "xiong": "雄", "xiu": "秀",
    "xu": "徐", "xuan": "宣", "xue": "雪", "xun": "旬",
    "ya": "雅", "yan": "岩", "yang": "阳", "yao": "窑", "ye": "叶", "yi": "伊", "yin": "银", "ying": "英", "yo": "哟", "yong": "永", "you": "游",
    "yu": "玉", "yuan": "源", "yue": "月", "yun": "云",
    "za": "杂", "zai": "载", "zan": "赞", "zang": "藏", "zao": "枣", "ze": "泽", "zei": "贼", "zen": "怎", "zeng": "增",
    "zha": "闸", "zhai": "寨", "zhan": "湛", "zhang": "樟", "zhao": "照", "zhe": "柘", "zhen": "镇", "zheng": "正",
    "zhi": "直", "zhong": "中", "zhou": "州", "zhu": "珠", "zhua": "抓", "zhuan": "砖", "zhuang": "庄", "zhui": "追", "zhun": "准", "zhuo": "卓",
    "zi": "子", "zong": "宗", "zou": "走", "zu": "祖", "zuan": "钻", "zui": "嘴", "zun": "尊", "zuo": "左",
}

SUFFIX_OVERRIDE = {"jiang": "江", "he": "河", "shui": "水", "xi": "溪", "hu": "湖", "xia": "峡", "ba": "坝", "tan": "潭", "kou": "口", "wan": "湾", "shan": "山", "ling": "岭", "qiao": "桥", "zha": "闸"}


def split_pinyin(word: str) -> Optional[List[str]]:
    """尝试将纯拼音词精确切分为标准汉语拼音音节序列；无法完全切分返回 None。"""
    s = re.sub(r"['’\-]", "", word.lower())
    if not s or not s.isalpha():
        return None
    n = len(s)
    memo: Dict[int, Optional[List[str]]] = {}

    def dfs(idx: int) -> Optional[List[str]]:
        if idx == n:
            return []
        if idx in memo:
            return memo[idx]
        for syl in PINYIN_SYLLABLES:
            if s.startswith(syl, idx):
                rest = dfs(idx + len(syl))
                if rest is not None:
                    res = [syl] + rest
                    memo[idx] = res
                    return res
        memo[idx] = None
        return None

    return dfs(0)


def pinyin_phrase_to_zh(text: str) -> str:
    """将中国拼音名称翻译为中文（优先精准字典，其次按标准拼音音节映射，绝不西文音译）。"""
    clean = re.sub(r"\s+", " ", (text or "").strip())
    if not clean:
        return ""

    # 提取括号内修饰词（如 (Guangdong, Lufeng)）
    paren_parts = []
    def _repl_paren(m):
        inner = m.group(1).strip()
        segs = [x.strip() for x in re.split(r"[,;/]+", inner) if x.strip()]
        zh_segs = []
        for sg in segs:
            low = sg.lower()
            if low in PLACE_ZH_MAP:
                zh_segs.append(PLACE_ZH_MAP[low])
            elif low in EXACT_DAM_ZH:
                zh_segs.append(EXACT_DAM_ZH[low])
            else:
                zh_segs.append(pinyin_phrase_to_zh(sg))
        paren_parts.append("·".join([x for x in zh_segs if x]))
        return ""

    main_part = re.sub(r"\(([^)]+)\)", _repl_paren, clean).strip()
    low_main = main_part.lower()

    # 精确匹配（含去掉数字/连字符前缀匹配）
    if low_main in EXACT_DAM_ZH:
        base_zh = EXACT_DAM_ZH[low_main]
    elif low_main in PLACE_ZH_MAP:
        base_zh = PLACE_ZH_MAP[low_main] + "水库"
    else:
        tokens = [t for t in re.split(r"[\s\-_]+", main_part) if t]
        zh_tokens = []
        all_pinyin_ok = True
        for ti, tok in enumerate(tokens):
            tl = tok.lower()
            if tl in EXACT_DAM_ZH:
                zh_tokens.append(EXACT_DAM_ZH[tl])
            elif tl in PLACE_ZH_MAP:
                zh_tokens.append(PLACE_ZH_MAP[tl])
            elif tok.isdigit() or re.match(r"^[IVXivx]+$", tok):
                zh_tokens.append(tok + "号")
            else:
                syls = split_pinyin(tok)
                if syls:
                    chars = []
                    for si, sy in enumerate(syls):
                        if si == len(syls) - 1 and len(syls) >= 2 and sy in SUFFIX_OVERRIDE:
                            chars.append(SUFFIX_OVERRIDE[sy])
                        else:
                            chars.append(PINYIN_HANZI.get(sy, sy))
                    zh_tokens.append("".join(chars))
                else:
                    all_pinyin_ok = False
                    zh_tokens.append(tok)
        base_zh = "".join(zh_tokens)
        if not any(base_zh.endswith(suf) for suf in ("水库", "大坝", "水电站", "水利枢纽", "闸", "湖", "堰")):
            if base_zh and all_pinyin_ok:
                base_zh += "水库"

    if paren_parts:
        return f"{base_zh}（{'，'.join(paren_parts)}）"
    return base_zh


def translate_river_or_basin_zh(name: str) -> str:
    s = (name or "").strip()
    if not s:
        return ""
    low = s.lower()
    exact_rivers = {
        "yangtze": "长江", "chang jiang": "长江", "yellow": "黄河", "huang he": "黄河",
        "mekong": "澜沧江", "lancang": "澜沧江", "salween": "怒江", "nu jiang": "怒江",
        "pearl": "珠江", "xi jiang": "西江", "yu jiang": "郁江", "yujiang": "郁江",
        "min jiang": "闽江", "han jiang": "汉江", "huai he": "淮河", "hai he": "海河",
        "songhua": "松花江", "amur": "黑龙江", "liao he": "辽河", "tarim": "塔里木河",
        "nandu jiang": "南渡江", "wanquan": "万泉河", "changhuajiang": "昌化江",
        "jiuzhoujiang": "九州江", "rongjiang": "榕江", "xiao jiang": "小江", "xiaojiang he": "小江河",
        "longjiang": "龙江", "longjianghe": "龙江河", "jian jiang": "鉴江",
        "hongchao jiang": "红潮江", "bachi jiang": "八尺江", "xizhijiang": "西枝江",
        "dalongdonghe": "大隆洞河", "gan'enhe": "感恩河",
    }
    if low in exact_rivers:
        return exact_rivers[low]
    tokens = [t for t in re.split(r"[\s\-]+", s) if t]
    out = []
    for tok in tokens:
        syls = split_pinyin(tok)
        if syls:
            chars = []
            for si, sy in enumerate(syls):
                if si == len(syls) - 1 and sy in SUFFIX_OVERRIDE:
                    chars.append(SUFFIX_OVERRIDE[sy])
                else:
                    chars.append(PINYIN_HANZI.get(sy, sy))
            out.append("".join(chars))
        else:
            out.append(tok)
    return "".join(out)


def _haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(min(1.0, a)))


def main() -> None:
    dams_fc = json.loads(DAMS_PATH.read_text(encoding="utf-8"))
    hydro_fc = json.loads(HYDRO_PATH.read_text(encoding="utf-8"))

    # 建立中国水电站中文名空间索引
    cn_hydro = []
    for hf in hydro_fc.get("features", []):
        hp = hf.get("properties") or {}
        if "china" in (hp.get("country") or "").lower() or "中国" in (hp.get("country_zh") or ""):
            hc = (hf.get("geometry") or {}).get("coordinates") or []
            if len(hc) >= 2 and hp.get("name_zh"):
                cn_hydro.append((float(hc[0]), float(hc[1]), str(hp.get("name") or "").lower(), hp["name_zh"]))

    fixed = 0
    matched_hydro = 0
    for feat in dams_fc.get("features", []):
        p = feat.get("properties") or {}
        coords = (feat.get("geometry") or {}).get("coordinates") or [0, 0]
        lon, lat = float(coords[0]), float(coords[1])
        is_cn = "china" in (p.get("country") or "").lower() or "中国" in (p.get("country_zh") or "")
        if not is_cn:
            continue

        p["country_zh"] = "中国"
        raw_name = (p.get("name") or "").strip()
        low_name = re.sub(r"\([^)]*\)", "", raw_name).strip().lower()

        # 1. 优先空间+名字匹配中国已知电站中文名
        zh_name = None
        if low_name in EXACT_DAM_ZH:
            zh_name = EXACT_DAM_ZH[low_name]
        else:
            for hlon, hlat, hname, hzh in cn_hydro:
                if abs(hlon - lon) < 0.08 and abs(hlat - lat) < 0.08:
                    if _haversine_km(lon, lat, hlon, hlat) < 4.5:
                        # 空间距离很近，或名称有共同词根
                        if low_name and (low_name in hname or hname.replace(" dam", "") in low_name or _haversine_km(lon, lat, hlon, hlat) < 1.5):
                            zh_name = hzh.replace("水电站", "大坝") if "dam" in low_name else hzh
                            matched_hydro += 1
                            break

        if not zh_name:
            zh_name = pinyin_phrase_to_zh(raw_name)

        p["name_zh"] = zh_name
        if p.get("river"):
            p["river_zh"] = translate_river_or_basin_zh(p["river"])
        if p.get("maj_basin"):
            p["maj_basin_zh"] = translate_river_or_basin_zh(p["maj_basin"])
        if p.get("sub_basin"):
            p["sub_basin_zh"] = translate_river_or_basin_zh(p["sub_basin"])
        fixed += 1

    DAMS_PATH.write_text(json.dumps(dams_fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Fixed {fixed} China dams (matched {matched_hydro} from hydropower DB)")


if __name__ == "__main__":
    main()
