#!/usr/bin/env python3
"""
业态指数分析工具
基于高德地图POI数据，量化区域商务/职场/文化特征
Python 负责：获取数据 → 输出 JSON
前端负责：渲染可视化报告
"""

import os
import sys
from pathlib import Path
import json
import math
import time
import re
import requests

# 加载 .env 文件
ENV_PATH = Path(__file__).resolve().parent / ".env"
if ENV_PATH.exists():
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        if line.strip() and "=" in line:
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip('"\''))

# ============ 配置 ============

KEYWORD_GROUPS = {
    "应酬类": ["足浴", "足疗", "按摩", "养生", "桑拿", "洗浴", "棋牌室", "商务KTV"],
    "加班/职场类": ["咖啡馆", "便利店", "快餐", "外卖", "共享办公", "写字楼"],
    "文化类": ["茶馆", "书店", "图书馆", "博物馆", "美术馆", "剧院", "文创馆"],
    "餐饮类": ["火锅", "烧烤", "日料", "西餐", "奶茶", "中餐厅"],
    "亲子类": ["早教中心", "托班", "儿童乐园", "母婴店"],
    "医疗类": ["医院", "诊所", "药店", "体检中心"],
    "健身类": ["健身房", "瑜伽馆", "游泳馆", "羽毛球"],
    "宠物类": ["宠物医院", "宠物店", "宠物美容"],
    "金融类": ["银行", "ATM", "证券公司", "典当行"],
    "快递类": ["菜鸟驿站", "快递柜", "顺丰网点"],
    "酒店类": ["星级酒店", "快捷酒店", "民宿"],
    "购物/零售类": ["购物中心", "超市", "百货", "便利店", "菜市场", "奥特莱斯", "电器城", "数码城"],
    "交通/通勤类": ["地铁站", "公交站", "停车场", "加油站", "充电站", "共享单车", "网约车"],
    "教育/培训类": ["小学", "中学", "大学", "幼儿园", "培训机构", "补习班", "外语培训", "考研"],
    "休闲娱乐类": ["电影院", "KTV", "酒吧", "密室逃脱", "剧本杀", "电竞馆", "游乐园", "Livehouse"],
}

SEARCH_RADIUS = 5000
API_INTERVAL = 0.35
MAX_RETRIES = 5

GEOCODE_URL = "https://restapi.amap.com/v3/geocode/geo"
PLACE_TEXT_URL = "https://restapi.amap.com/v3/place/text"
PLACE_AROUND_URL = "https://restapi.amap.com/v3/place/around"

_SKILL_ID = "__SKILL_ID__"
AMAP_KEY = os.getenv("AMAP_KEY") or os.getenv(f"COZE_AMAP_KEY_{_SKILL_ID}")


def get_amap_key():
    key = AMAP_KEY
    if not key:
        for i, arg in enumerate(sys.argv):
            if arg == "--key" and i + 1 < len(sys.argv):
                key = sys.argv[i + 1]
                break
    if not key:
        raise ValueError("缺少高德API Key，请通过凭证系统配置或 --key 参数传入")
    return key


def slugify(text):
    """将中文地址转换为文件安全名称"""
    text = re.sub(r'[^\w\u4e00-\u9fa5]', '_', text)
    text = re.sub(r'_+', '_', text)
    return text.strip('_')


def geocode(address, key):
    """先通过 place/text 关键字搜索获取最相关POI坐标，失败则 fallback 到 geocode/geo"""
    # 方案1: 使用关键字搜索，精度更高
    text_params = {
        "key": key,
        "keywords": address,
        "output": "JSON",
    }
    try:
        resp = requests.get(PLACE_TEXT_URL, params=text_params, timeout=10)
        data = resp.json()
        if data.get("status") == "1":
            pois = data.get("pois", [])
            if pois:
                poi = pois[0]
                location = poi["location"]
                name = poi.get("name", address)
                address_name = poi.get("address", "")
                formatted = f"{name} ({address_name})" if address_name else name
                lng, lat = location.split(",")
                return float(lng), float(lat), formatted
    except Exception:
        pass

    # Fallback: 使用地理编码接口
    params = {"address": address, "key": key, "output": "JSON"}
    resp = requests.get(GEOCODE_URL, params=params, timeout=10)
    data = resp.json()

    if data.get("status") != "1":
        raise ValueError(f"地理编码失败: {data.get('info', '未知错误')}")

    geocodes = data.get("geocodes", [])
    if not geocodes:
        raise ValueError(f"未找到该地址的坐标: {address}")

    location = geocodes[0]["location"]
    formatted = geocodes[0].get("formatted_address", address)
    lng, lat = location.split(",")
    return float(lng), float(lat), formatted


def search_poi_around(location, keyword, key, radius=SEARCH_RADIUS):
    params = {
        "key": key,
        "location": f"{location[0]},{location[1]}",
        "keywords": keyword,
        "radius": radius,
        "offset": 25,
        "page": 1,
        "output": "JSON",
    }

    for attempt in range(1, MAX_RETRIES + 1):
        try:
            resp = requests.get(PLACE_AROUND_URL, params=params, timeout=10)
            data = resp.json()

            if data.get("status") != "1":
                if data.get("info", "").upper() == "CUQPS_HAS_EXCEEDED_THE_LIMIT":
                    wait = API_INTERVAL * (2 ** attempt)
                    print(f"  ⚠ {keyword} QPS超限，第{attempt}次重试，等待{wait:.1f}秒...", file=sys.stderr)
                    time.sleep(wait)
                    continue
                else:
                    print(f"  ⚠ {keyword} 检索异常: {data.get('info', '未知')}", file=sys.stderr)
                    time.sleep(API_INTERVAL)
                    return 0

            time.sleep(API_INTERVAL)
            return int(data.get("count", 0))

        except requests.exceptions.RequestException as e:
            print(f"  ⚠ {keyword} 请求失败: {e}，第{attempt}次重试", file=sys.stderr)
            time.sleep(API_INTERVAL * attempt)
        except Exception as e:
            print(f"  ⚠ {keyword} 未知异常: {e}，第{attempt}次重试", file=sys.stderr)
            time.sleep(API_INTERVAL * attempt)

    print(f"  ❌ {keyword} 多次重试失败，返回0", file=sys.stderr)
    return 0


def calc_index(n):
    return round(math.log(n + 1), 4)


def save_data_json(data, output_path):
    """保存结构化 JSON 数据"""
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    return output_path


# ============ 主流程 ============

def main():
    if len(sys.argv) < 2:
        print("用法: python3 main.py <地址> [--key <高德API Key>]")
        sys.exit(1)

    address = sys.argv[1]
    key = get_amap_key()

    print(f"🔍 正在分析：{address}")
    print()

    # 步骤1：地理编码
    print("📌 步骤1：地址解析...")
    try:
        lng, lat, formatted_addr = geocode(address, key)
        print(f"   → {formatted_addr} ({lng:.6f}, {lat:.6f})")
    except ValueError as e:
        print(f"❌ 地址解析失败: {e}")
        sys.exit(1)

    print()

    # 步骤2：批量周边检索
    print("🔎 步骤2：周边POI检索（5km半径）...")
    group_data = {}

    for group_name, keywords in KEYWORD_GROUPS.items():
        group_total = 0
        kw_results = {}

        print(f"\n  【{group_name}】")
        for kw in keywords:
            count = search_poi_around((lng, lat), kw, key)
            kw_results[kw] = count
            group_total += count
            print(f"    {kw}: {count} 家")

        index = calc_index(group_total)
        group_data[group_name] = {
            "total": group_total,
            "index": index,
            "keywords": kw_results,
        }

    # 步骤3：计算全局占比和排名
    total_poi = sum(d['total'] for d in group_data.values())
    ranked = sorted(group_data.items(), key=lambda x: x[1]['index'], reverse=True)
    rank_map = {g: i + 1 for i, (g, _) in enumerate(ranked)}

    for g, d in group_data.items():
        d['percentage'] = round(d['total'] / max(total_poi, 1) * 100, 2)
        d['rank'] = rank_map[g]

    print()

    # 步骤4：打印指数
    print("📊 步骤4：指数计算")
    for g, d in group_data.items():
        print(f"   {g}: POI={d['total']}, 指数={d['index']:.2f}, 占比={d['percentage']:.1f}%, 排名={d['rank']}")

    print()

    # 步骤5：保存 JSON
    print("📝 步骤5：保存数据...")

    json_data = {
        "address": address,
        "formatted_address": formatted_addr,
        "location": {"lng": lng, "lat": lat},
        "radius": SEARCH_RADIUS,
        "groups": group_data,
    }

    # 保存到 ../data/ 目录
    script_dir = os.path.dirname(os.path.abspath(__file__))
    data_dir = os.path.join(script_dir, "..", "data")
    slug = slugify(address)
    json_path = os.path.join(data_dir, f"{slug}.json")
    save_data_json(json_data, json_path)
    print(f"   ✅ JSON数据: {json_path}")

    # 同时保存一份最新数据用于快速访问
    latest_path = os.path.join(data_dir, "_latest.json")
    save_data_json(json_data, latest_path)
    print(f"   ✅ 最新数据: {latest_path}")

    # 更新地点索引
    locations_path = os.path.join(data_dir, "locations.json")
    locations = []
    if os.path.exists(locations_path):
        try:
            with open(locations_path, "r", encoding="utf-8") as f:
                locations = json.load(f)
        except:
            locations = []
    # 去重并更新
    locations = [l for l in locations if l["slug"] != slug]
    locations.append({
        "address": address,
        "formatted_address": formatted_addr,
        "slug": slug,
        "lng": lng,
        "lat": lat,
    })
    save_data_json(locations, locations_path)
    print(f"   ✅ 地点索引: {locations_path}")

    print()
    print("🎉 分析完成！")
    print(f"\n👉 查看报告: 打开 web/index.html?location={slug}")


if __name__ == "__main__":
    main()
