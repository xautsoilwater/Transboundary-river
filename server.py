#!/usr/bin/env python3
"""
双栈本地/线上 HTTP 服务 (Dual-Stack IPv4 + IPv6 Server) - 安全登录鉴权 + 实时热同步版
- 鉴权门禁：基于 HMAC-SHA256 签名 HttpOnly Session Cookie，保护所有页面与数据 API
- 实时热同步：零静态构建缓存，配合 Cloudflare Tunnel 提供公网 HTTPS 线上登录预览，本地任何修改即刻生效
- 单一数据源：以 data/*.geojson 为唯一持久化源，支持内存缓存 + Gzip 流式加载与 /api/patch_feature 增量写盘
"""
import os
import sys
import json
import gzip
import time
import hmac
import hashlib
import base64
import socket
import threading
import http.server
import http.cookies
import urllib.request
from typing import Dict, Any, Optional, Tuple

PORT = int(os.environ.get('WEFE_PORT', 8099))
DIRECTORY = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(DIRECTORY, 'data')
DEM_CACHE_DIR = os.path.join(DATA_DIR, 'dem_tiles')
USER_STATES_DIR = os.path.join(DIRECTORY, 'user_states')
AUTH_CONFIG_PATH = os.path.join(DIRECTORY, 'auth_config.json')
SESSION_COOKIE_NAME = 'wefe_session'
os.makedirs(DEM_CACHE_DIR, exist_ok=True)
os.makedirs(USER_STATES_DIR, exist_ok=True)
SAVE_LOCK = threading.Lock()

UI_BUNDLE_FILES = [
    'src/ui/basemap_dem_controller.js',
    'src/ui/layout_domain_controller.js',
    'src/ui/water_style_panel.js',
    'src/ui/science_charts_engine.js',
    'src/ui/river_editor_panel.js',
    'src/ui/lake_editor_panel.js',
    'src/ui/grdc_station_panel.js',
    'src/ui/persistence_merge_table.js'
]

LAYER_FILES: Dict[str, str] = {
    'basin_boundary': 'basin_boundary.geojson',
    'river_network': 'river_network.geojson',
    'hydraulic_nodes': 'hydraulic_nodes.geojson',
    'grdc_stations': 'grdc_stations.geojson',
    'irrigation_districts': 'irrigation_districts.geojson',
    'aral_sea_multi_epochs': 'aral_sea_multi_epochs.geojson',
    'central_asia_lakes': 'central_asia_lakes.geojson',
    'central_asia_cities': 'central_asia_cities.geojson',
    'central_asia_countries': 'central_asia_countries.geojson',
    'sub_basins': 'sub_basins.geojson'
}

_BUNDLE_CACHE: Dict[str, Any] = {
    'js_bytes': None,
    'js_gzip_bytes': None,
    'json_bytes': None,
    'json_gzip_bytes': None,
    'core_json_bytes': None,
    'core_gzip_bytes': None,
    'sec_json_bytes': None,
    'sec_gzip_bytes': None,
    'version': '',
    'mtimes': {}
}

_UI_BUNDLE_CACHE: Dict[str, Any] = {
    'raw': None,
    'gzip': None,
    'etag': ''
}

_STATIC_CACHE: Dict[str, Dict[str, Any]] = {}
_STATIC_LOCK = threading.Lock()
GZIPPABLE_EXTS = {'.html', '.js', '.mjs', '.css', '.json', '.geojson', '.svg', '.txt'}
MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.geojson': 'application/geo+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8'
}


def load_auth_config() -> Dict[str, Any]:
    if os.path.exists(AUTH_CONFIG_PATH):
        try:
            with open(AUTH_CONFIG_PATH, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception as e:
            print(f"[Auth Warning] Failed to read auth_config.json: {e}")
    return {
        "secret_key": "wefe_aral_basin_dss_hmac_secret_2026_v1",
        "session_ttl_seconds": 604800,
        "users": {
            "admin": {"password": "wefe2026", "role": "管理员", "display_name": "流域系统管理员"}
        }
    }


def create_session_token(username: str) -> Tuple[str, int]:
    cfg = load_auth_config()
    secret = cfg.get('secret_key', 'wefe_secret').encode('utf-8')
    ttl = int(cfg.get('session_ttl_seconds', 604800))
    exp = int(time.time()) + ttl
    payload_str = f"{username}|{exp}"
    payload_b64 = base64.urlsafe_b64encode(payload_str.encode('utf-8')).decode('ascii').rstrip('=')
    sig = hmac.new(secret, payload_b64.encode('ascii'), hashlib.sha256).hexdigest()
    return f"{payload_b64}.{sig}", ttl


def verify_session_token(cookie_header: Optional[str]) -> Optional[Dict[str, Any]]:
    if not cookie_header:
        return None
    cookies = http.cookies.SimpleCookie()
    try:
        cookies.load(cookie_header)
    except Exception:
        return None
    if SESSION_COOKIE_NAME not in cookies:
        return None
    token = cookies[SESSION_COOKIE_NAME].value
    if '.' not in token:
        return None
    payload_b64, sig = token.split('.', 1)
    cfg = load_auth_config()
    secret = cfg.get('secret_key', 'wefe_secret').encode('utf-8')
    expected_sig = hmac.new(secret, payload_b64.encode('ascii'), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None
    try:
        padded = payload_b64 + '=' * (-len(payload_b64) % 4)
        payload_str = base64.urlsafe_b64decode(padded.encode('ascii')).decode('utf-8')
        username, exp_str = payload_str.rsplit('|', 1)
        if int(exp_str) < int(time.time()):
            return None
        user_info = cfg.get('users', {}).get(username)
        if not user_info:
            return None
        return {
            'username': username,
            'role': user_info.get('role', '用户'),
            'display_name': user_info.get('display_name', username)
        }
    except Exception:
        return None


def get_current_mtimes() -> Dict[str, float]:
    mtimes: Dict[str, float] = {}
    for key, fname in LAYER_FILES.items():
        fpath = os.path.join(DATA_DIR, fname)
        if os.path.exists(fpath):
            mtimes[key] = os.path.getmtime(fpath)
    return mtimes


def invalidate_bundle_cache() -> None:
    for k in ('js_bytes', 'js_gzip_bytes', 'json_bytes', 'json_gzip_bytes', 'core_json_bytes', 'core_gzip_bytes', 'sec_json_bytes', 'sec_gzip_bytes'):
        _BUNDLE_CACHE[k] = None
    _BUNDLE_CACHE['version'] = ''


def _ensure_bundle_cache() -> None:
    with SAVE_LOCK:
        cur_mtimes = get_current_mtimes()
        if _BUNDLE_CACHE['json_bytes'] is None or _BUNDLE_CACHE['mtimes'] != cur_mtimes:
            bundle: Dict[str, Any] = {}
            for key, fname in LAYER_FILES.items():
                fpath = os.path.join(DATA_DIR, fname)
                if os.path.exists(fpath):
                    with open(fpath, 'r', encoding='utf-8') as bf:
                        bundle[key] = json.load(bf)

            # 全量数据包
            json_str = json.dumps(bundle, ensure_ascii=False, separators=(',', ':'))
            json_bytes = json_str.encode('utf-8')
            js_bytes = ('window.BASIN_GEODATA_BUNDLE = ' + json_str + ';\n').encode('utf-8')
            ver_hash = hashlib.md5(json.dumps(cur_mtimes, sort_keys=True).encode('utf-8')).hexdigest()[:12]

            # 分级渐进数据包：Core（首屏干流+大湖+全球城市国界）与 Secondary（3~5级细支流+微水体）
            rivers_fc = bundle.get('river_network') or {'type': 'FeatureCollection', 'features': []}
            lakes_fc = bundle.get('central_asia_lakes') or {'type': 'FeatureCollection', 'features': []}
            core_rivers = [f for f in rivers_fc.get('features', []) if int((f.get('properties') or {}).get('order') or 4) <= 2]
            sec_rivers = [f for f in rivers_fc.get('features', []) if int((f.get('properties') or {}).get('order') or 4) > 2]
            core_lakes = [f for f in lakes_fc.get('features', []) if float((f.get('properties') or {}).get('area_sqkm') or 0) >= 50]
            sec_lakes = [f for f in lakes_fc.get('features', []) if float((f.get('properties') or {}).get('area_sqkm') or 0) < 50]

            core_bundle = dict(bundle)
            core_bundle['river_network'] = {'type': 'FeatureCollection', 'features': core_rivers}
            core_bundle['central_asia_lakes'] = {'type': 'FeatureCollection', 'features': core_lakes}

            sec_bundle = {
                'river_network': {'type': 'FeatureCollection', 'features': sec_rivers},
                'central_asia_lakes': {'type': 'FeatureCollection', 'features': sec_lakes}
            }

            core_json_bytes = json.dumps(core_bundle, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
            sec_json_bytes = json.dumps(sec_bundle, ensure_ascii=False, separators=(',', ':')).encode('utf-8')

            _BUNDLE_CACHE['json_bytes'] = json_bytes
            _BUNDLE_CACHE['json_gzip_bytes'] = gzip.compress(json_bytes, compresslevel=5)
            _BUNDLE_CACHE['js_bytes'] = js_bytes
            _BUNDLE_CACHE['js_gzip_bytes'] = gzip.compress(js_bytes, compresslevel=5)
            _BUNDLE_CACHE['core_json_bytes'] = core_json_bytes
            _BUNDLE_CACHE['core_gzip_bytes'] = gzip.compress(core_json_bytes, compresslevel=5)
            _BUNDLE_CACHE['sec_json_bytes'] = sec_json_bytes
            _BUNDLE_CACHE['sec_gzip_bytes'] = gzip.compress(sec_json_bytes, compresslevel=5)
            _BUNDLE_CACHE['version'] = ver_hash
            _BUNDLE_CACHE['mtimes'] = cur_mtimes


def build_geodata_bundle_bytes(accept_gzip: bool = False, as_json: bool = False, part: str = 'full') -> Tuple[bytes, str]:
    _ensure_bundle_cache()
    ver = _BUNDLE_CACHE['version']
    if part == 'core':
        data = _BUNDLE_CACHE['core_gzip_bytes'] if (accept_gzip and _BUNDLE_CACHE['core_gzip_bytes']) else _BUNDLE_CACHE['core_json_bytes']
    elif part == 'secondary':
        data = _BUNDLE_CACHE['sec_gzip_bytes'] if (accept_gzip and _BUNDLE_CACHE['sec_gzip_bytes']) else _BUNDLE_CACHE['sec_json_bytes']
    elif as_json:
        data = _BUNDLE_CACHE['json_gzip_bytes'] if (accept_gzip and _BUNDLE_CACHE['json_gzip_bytes']) else _BUNDLE_CACHE['json_bytes']
    else:
        data = _BUNDLE_CACHE['js_gzip_bytes'] if (accept_gzip and _BUNDLE_CACHE['js_gzip_bytes']) else _BUNDLE_CACHE['js_bytes']
    return data, ver


def build_ui_bundle_bytes(accept_gzip: bool = False) -> Tuple[bytes, str]:
    sig_parts = []
    for rel in UI_BUNDLE_FILES:
        fp = os.path.join(DIRECTORY, rel)
        if os.path.exists(fp):
            st = os.stat(fp)
            sig_parts.append(f"{st.st_mtime_ns}-{st.st_size}")
    etag = '"' + hashlib.md5('|'.join(sig_parts).encode('utf-8')).hexdigest()[:12] + '"'
    with _STATIC_LOCK:
        if _UI_BUNDLE_CACHE['raw'] is None or _UI_BUNDLE_CACHE['etag'] != etag:
            chunks = []
            for rel in UI_BUNDLE_FILES:
                fp = os.path.join(DIRECTORY, rel)
                if os.path.exists(fp):
                    with open(fp, 'r', encoding='utf-8') as f:
                        chunks.append(f"\n/* === {rel} === */\n" + f.read())
            raw = '\n'.join(chunks).encode('utf-8')
            _UI_BUNDLE_CACHE['raw'] = raw
            _UI_BUNDLE_CACHE['gzip'] = gzip.compress(raw, compresslevel=5)
            _UI_BUNDLE_CACHE['etag'] = etag
        data = _UI_BUNDLE_CACHE['gzip'] if (accept_gzip and _UI_BUNDLE_CACHE['gzip']) else _UI_BUNDLE_CACHE['raw']
        return data, etag


def _get_user_state_path(username: str) -> str:
    safe_name = ''.join(c for c in str(username) if c.isalnum() or c in ('_', '-')) or 'default'
    return os.path.join(USER_STATES_DIR, f"{safe_name}.json")


def load_user_state(username: str) -> Dict[str, Any]:
    fp = _get_user_state_path(username)
    if os.path.exists(fp):
        try:
            with open(fp, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception as e:
            print(f"[UserState] 读取 {username} 状态失败: {e}")
    return {}


def deep_merge_dict(base: Dict[str, Any], patch: Dict[str, Any]) -> Dict[str, Any]:
    for k, v in patch.items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            deep_merge_dict(base[k], v)
        else:
            base[k] = v
    return base


def atomic_write_json(target_path: str, data_obj: Any) -> None:
    tid = f"{os.getpid()}_{threading.get_ident()}"
    tmp_path = f"{target_path}.{tid}.tmp"
    with open(tmp_path, 'w', encoding='utf-8') as f:
        json.dump(data_obj, f, ensure_ascii=False)
    os.replace(tmp_path, target_path)


class CustomRequestHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def _read_json_body(self) -> Any:
        content_length = int(self.headers.get('Content-Length', 0))
        post_bytes = bytearray()
        while len(post_bytes) < content_length:
            chunk = self.rfile.read(min(content_length - len(post_bytes), 65536))
            if not chunk:
                break
            post_bytes.extend(chunk)
        raw_bytes = bytes(post_bytes)
        if 'gzip' in (self.headers.get('Content-Encoding') or '').lower():
            raw_bytes = gzip.decompress(raw_bytes)
        return json.loads(raw_bytes.decode('utf-8'))

    def _send_json(self, status_code: int, payload: Dict[str, Any], extra_headers: Optional[Dict[str, str]] = None) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Access-Control-Allow-Origin', '*')
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _redirect(self, location: str) -> None:
        self.send_response(302)
        self.send_header('Location', location)
        self.send_header('Content-Length', '0')
        self.end_headers()

    def _get_current_user(self) -> Optional[Dict[str, Any]]:
        return verify_session_token(self.headers.get('Cookie'))

    def _serve_static_fast(self, file_path: str) -> bool:
        if not os.path.isfile(file_path):
            return False
        ext = os.path.splitext(file_path)[1].lower()
        stat = os.stat(file_path)
        mtime_ns = stat.st_mtime_ns
        size = stat.st_size
        etag = f'"{mtime_ns}-{size}"'

        if self.headers.get('If-None-Match') == etag:
            self.send_response(304)
            self.send_header('ETag', etag)
            self.send_header('Cache-Control', 'public, max-age=0, must-revalidate')
            self.end_headers()
            return True

        accept_enc = self.headers.get('Accept-Encoding', '')
        use_gzip = ('gzip' in accept_enc) and (ext in GZIPPABLE_EXTS)

        with _STATIC_LOCK:
            cached = _STATIC_CACHE.get(file_path)
            if not cached or cached['mtime_ns'] != mtime_ns or cached['size'] != size:
                with open(file_path, 'rb') as f:
                    raw = f.read()
                gz = gzip.compress(raw, compresslevel=5) if (ext in GZIPPABLE_EXTS and len(raw) > 512) else None
                cached = {
                    'mtime_ns': mtime_ns,
                    'size': size,
                    'etag': etag,
                    'raw': raw,
                    'gzip': gz
                }
                _STATIC_CACHE[file_path] = cached

        body = cached['gzip'] if (use_gzip and cached['gzip'] is not None) else cached['raw']
        is_gz = use_gzip and (cached['gzip'] is not None)
        ctype = MIME_TYPES.get(ext, 'application/octet-stream')

        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('ETag', etag)
        self.send_header('Cache-Control', 'public, max-age=0, must-revalidate')
        self.send_header('Vary', 'Accept-Encoding')
        if is_gz:
            self.send_header('Content-Encoding', 'gzip')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        return True

    def do_HEAD(self) -> None:
        clean_path = self.path.split('?')[0]
        user = self._get_current_user()
        if clean_path in ('/login', '/login.html') or (user and clean_path in ('/', '/index.html')):
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.end_headers()
            return
        if not user and not (clean_path.startswith('/vendor/') or clean_path.startswith('/styles/') or clean_path == '/favicon.ico'):
            self.send_response(302)
            self.send_header('Location', '/login')
            self.end_headers()
            return
        super().do_HEAD()

    def do_GET(self) -> None:
        clean_path = self.path.split('?')[0]
        user = self._get_current_user()

        # 0. 登录页与认证状态公开路由
        if clean_path in ('/login', '/login.html'):
            if user:
                self._redirect('/index.html')
                return
            self._serve_static_fast(os.path.join(DIRECTORY, 'login.html'))
            return

        if clean_path == '/api/auth_status':
            if user:
                self._send_json(200, {"authenticated": True, "user": user})
            else:
                self._send_json(200, {"authenticated": False, "user": None})
            return

        if clean_path == '/api/logout':
            self.send_response(302)
            self.send_header('Set-Cookie', f"{SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")
            self.send_header('Location', '/login')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return

        # 鉴权门禁：未登录拦截所有业务路由与数据资源 (放行 /vendor/ 与 /styles/ 供登录页秒开加载)
        is_public_asset = clean_path.startswith('/vendor/') or clean_path.startswith('/styles/') or clean_path == '/favicon.ico'
        if not user and not is_public_asset:
            if clean_path.startswith('/api/'):
                self._send_json(401, {"status": "error", "message": "未登录或会话已过期，请先登录"})
            else:
                self._redirect('/login')
            return

        # 0.2 读取当前登录用户的云端工作台全状态
        if clean_path == '/api/user_state':
            state = load_user_state(user['username']) if user else {}
            self._send_json(200, {"status": "success", "username": user['username'] if user else '', "state": state})
            return

        # 0.3 聚合 UI 脚本束 (/api/ui_bundle.js)，将 7 个连续 UI 控制器合并为 1 次请求 (Gzip ~35KB + ETag 304)
        if clean_path == '/api/ui_bundle.js':
            try:
                accept_enc = self.headers.get('Accept-Encoding', '')
                use_gzip = 'gzip' in accept_enc
                payload, etag = build_ui_bundle_bytes(accept_gzip=use_gzip)
                if self.headers.get('If-None-Match') == etag:
                    self.send_response(304)
                    self.send_header('ETag', etag)
                    self.send_header('Cache-Control', 'public, max-age=0, must-revalidate')
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header('Content-Type', 'application/javascript; charset=utf-8')
                self.send_header('ETag', etag)
                self.send_header('Cache-Control', 'public, max-age=0, must-revalidate')
                self.send_header('Vary', 'Accept-Encoding')
                if use_gzip:
                    self.send_header('Content-Encoding', 'gzip')
                self.send_header('Content-Length', str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            except Exception as e:
                self._send_json(500, {"status": "error", "message": str(e)})
                return

        # 0.4 GRDC 水文站点列表与单站实测径流时序按需查询接口
        if clean_path == '/api/grdc_stations':
            st_path = os.path.join(DATA_DIR, 'grdc_stations.geojson')
            no_cache = {'Cache-Control': 'no-cache, no-store, must-revalidate'}
            if os.path.exists(st_path):
                with open(st_path, 'r', encoding='utf-8') as sf:
                    self._send_json(200, json.load(sf), extra_headers=no_cache)
            else:
                self._send_json(200, {"type": "FeatureCollection", "name": "grdc_stations", "features": []}, extra_headers=no_cache)
            return

        if clean_path.startswith('/api/grdc_series/'):
            grdc_no = clean_path.split('/api/grdc_series/', 1)[1].strip('/')
            if not grdc_no or '/' in grdc_no or '..' in grdc_no:
                self._send_json(400, {"status": "error", "message": "Invalid grdc_no"})
                return
            ts_path = os.path.join(DATA_DIR, 'grdc_timeseries', f"{grdc_no}.json")
            if os.path.exists(ts_path):
                with open(ts_path, 'r', encoding='utf-8') as tf:
                    self._send_json(200, json.load(tf))
            else:
                self._send_json(404, {"status": "error", "message": "Series not found"})
            return

        # 0.4.5 NASA GSFC G-REALM 卫星测高湖泊水位与水域面积按需查询接口
        if clean_path == '/api/nasa_lakes_catalog':
            cat_path = os.path.join(DATA_DIR, 'nasa_gwm_catalog.json')
            if os.path.exists(cat_path):
                with open(cat_path, 'r', encoding='utf-8') as cf:
                    self._send_json(200, json.load(cf))
            else:
                self._send_json(200, [])
            return

        if clean_path.startswith('/api/nasa_lake_series/'):
            nasa_id = clean_path.split('/api/nasa_lake_series/', 1)[1].strip('/')
            if not nasa_id or '/' in nasa_id or '..' in nasa_id:
                self._send_json(400, {"status": "error", "message": "Invalid nasa_id"})
                return
            ts_path = os.path.join(DATA_DIR, 'nasa_gwm_timeseries', f"{nasa_id}.json")
            if os.path.exists(ts_path):
                with open(ts_path, 'r', encoding='utf-8') as tf:
                    self._send_json(200, json.load(tf))
            else:
                self._send_json(404, {"status": "error", "message": "NASA lake series not found"})
            return

        # 0.4.6 ECMWF GloFAS v4 (Open-Meteo Flood API) 精准断面主槽吸附 + GRDC 实测分月偏差校正代理
        if clean_path == '/api/glofas_river':
            try:
                from urllib.parse import urlparse as _uparse, parse_qs
                from tools.glofas_bias_correction import query_glofas_with_correction

                qs = parse_qs(_uparse(self.path).query)
                lat = float(qs.get('lat', [''])[0])
                lon = float(qs.get('lon', [''])[0])
                river_name = qs.get('river', [''])[0]
                snap = qs.get('snap', ['1'])[0] != '0'
                ref_grdc = qs.get('ref_grdc', ['auto'])[0]
                if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    self._send_json(400, {"status": "error", "message": "Invalid coordinates"})
                    return
                result = query_glofas_with_correction(
                    DATA_DIR, lat, lon, river_name=river_name, snap=snap, ref_grdc=ref_grdc
                )
                self._send_json(200, result)
            except Exception as e:
                self._send_json(502, {"status": "error", "message": f"GloFAS fetch failed: {e}"})
            return

        # 0.5 轻量级数据束版本指纹接口 (仅 ~120 字节，支持客户端 IndexedDB 0流量秒开校验)
        if clean_path == '/api/bundle_meta':
            try:
                _ensure_bundle_cache()
                self._send_json(200, {
                    "version": _BUNDLE_CACHE['version'],
                    "core_gzip_bytes": len(_BUNDLE_CACHE['core_gzip_bytes'] or b''),
                    "secondary_gzip_bytes": len(_BUNDLE_CACHE['sec_gzip_bytes'] or b''),
                    "json_gzip_bytes": len(_BUNDLE_CACHE['json_gzip_bytes'] or b''),
                    "json_raw_bytes": len(_BUNDLE_CACHE['json_bytes'] or b'')
                }, extra_headers={'Cache-Control': 'no-cache, must-revalidate'})
                return
            except Exception as e:
                self._send_json(500, {"status": "error", "message": str(e)})
                return

        # 1. 动态内存聚合 Bundle (支持全量 / 分级Core / 分级Secondary、Gzip 极速压缩与 ETag 304 协商缓存)
        if clean_path in ('/data/geodata_bundle.js', '/api/geodata_bundle.js', '/api/geodata_bundle.json', '/api/geodata_core.json', '/api/geodata_secondary.json'):
            try:
                as_json = clean_path.endswith('.json')
                part = 'core' if clean_path.endswith('_core.json') else ('secondary' if clean_path.endswith('_secondary.json') else 'full')
                accept_enc = self.headers.get('Accept-Encoding', '')
                use_gzip = 'gzip' in accept_enc
                payload, ver = build_geodata_bundle_bytes(accept_gzip=use_gzip, as_json=as_json, part=part)
                etag = f'"bundle-{ver}-{part}-{"json" if as_json else "js"}"'

                if self.headers.get('If-None-Match') == etag:
                    self.send_response(304)
                    self.send_header('ETag', etag)
                    self.send_header('Cache-Control', 'public, max-age=0, must-revalidate')
                    self.end_headers()
                    return

                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8' if as_json else 'application/javascript; charset=utf-8')
                self.send_header('ETag', etag)
                self.send_header('Cache-Control', 'public, max-age=0, must-revalidate')
                self.send_header('Vary', 'Accept-Encoding')
                if use_gzip:
                    self.send_header('Content-Encoding', 'gzip')
                self.send_header('Content-Length', str(len(payload)))
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(payload)
                return
            except Exception as e:
                self._send_json(500, {"status": "error", "message": f"Bundle load error: {e}"})
                return

        # 2. 真实高程 DEM 瓦片代理与高速本地缓存路由
        if clean_path.startswith('/api/dem_tiles/'):
            try:
                parts = clean_path.strip('/').split('/')
                if len(parts) >= 5:
                    z = int(parts[2])
                    x = int(parts[3])
                    y = int(parts[4].split('.')[0])
                    cached_file = os.path.join(DEM_CACHE_DIR, f"{z}_{x}_{y}.png")
                    if os.path.exists(cached_file):
                        with open(cached_file, 'rb') as f:
                            tile_bytes = f.read()
                        self.send_response(200)
                        self.send_header('Content-Type', 'image/png')
                        self.send_header('Content-Length', str(len(tile_bytes)))
                        self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
                        self.send_header('Access-Control-Allow-Origin', '*')
                        self.end_headers()
                        self.wfile.write(tile_bytes)
                        return

                    upstream_url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
                    req = urllib.request.Request(upstream_url, headers={'User-Agent': 'WEFE-DSS-Platform/2.0'})
                    with urllib.request.urlopen(req, timeout=12) as resp:
                        if resp.status == 200:
                            tile_bytes = resp.read()
                            tmp_f = f"{cached_file}.{os.getpid()}_{threading.get_ident()}.tmp"
                            with open(tmp_f, 'wb') as f:
                                f.write(tile_bytes)
                            os.replace(tmp_f, cached_file)
                            self.send_response(200)
                            self.send_header('Content-Type', 'image/png')
                            self.send_header('Content-Length', str(len(tile_bytes)))
                            self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
                            self.send_header('Access-Control-Allow-Origin', '*')
                            self.end_headers()
                            self.wfile.write(tile_bytes)
                            return
            except Exception as e:
                self._send_json(502, {"error": f"DEM tile fetch failed: {str(e)}"})
                return

        # 3. 高速静态文件服务 (Gzip + 内存缓存 + ETag 304 协商缓存)
        rel_path = clean_path.lstrip('/') or 'index.html'
        target_path = os.path.realpath(os.path.join(DIRECTORY, rel_path))
        if target_path.startswith(os.path.realpath(DIRECTORY)) and os.path.isfile(target_path):
            if self._serve_static_fast(target_path):
                return

        super().do_GET()

    def end_headers(self) -> None:
        # 仅对动态 API 接口默认禁用缓存，静态资源与瓦片保留各自的 ETag/Cache-Control 策略
        clean_path = self.path.split('?')[0]
        if clean_path.startswith('/api/') and not clean_path.startswith('/api/dem_tiles/') and not clean_path.startswith('/api/geodata_bundle'):
            self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        super().end_headers()

    def do_POST(self) -> None:
        clean_path = self.path.split('?')[0]

        # 0. 登录 & 登出 POST 接口
        if clean_path == '/api/login':
            try:
                body = self._read_json_body()
                username = (body.get('username') or '').strip()
                password = body.get('password') or ''
                cfg = load_auth_config()
                user_rec = cfg.get('users', {}).get(username)
                if user_rec and hmac.compare_digest(str(user_rec.get('password', '')), str(password)):
                    token, ttl = create_session_token(username)
                    cookie_val = f"{SESSION_COOKIE_NAME}={token}; Path=/; Max-Age={ttl}; HttpOnly; SameSite=Lax"
                    print(f"[Auth] 用户登录成功: {username}")
                    self._send_json(200, {
                        "status": "success",
                        "message": "登录成功",
                        "user": {
                            "username": username,
                            "role": user_rec.get('role', '用户'),
                            "display_name": user_rec.get('display_name', username)
                        }
                    }, extra_headers={'Set-Cookie': cookie_val})
                else:
                    self._send_json(401, {"status": "error", "message": "账号或密码不正确"})
            except Exception as e:
                self._send_json(400, {"status": "error", "message": str(e)})
            return

        if clean_path == '/api/logout':
            self._send_json(200, {"status": "success"}, extra_headers={
                'Set-Cookie': f"{SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax"
            })
            return

        # 写操作鉴权检查
        user = self._get_current_user()
        if not user:
            self._send_json(401, {"status": "error", "message": "未登录或会话已过期，无法执行保存操作"})
            return

        # 0.5 保存用户工作台全量/增量云端状态 (/api/user_state)
        if clean_path == '/api/user_state':
            try:
                body = self._read_json_body()
                patch = body.get('state') if isinstance(body, dict) and 'state' in body else body
                replace_all = bool(body.get('replace')) if isinstance(body, dict) else False
                if not isinstance(patch, dict):
                    self._send_json(400, {"status": "error", "message": "Invalid state payload"})
                    return
                with SAVE_LOCK:
                    state_path = _get_user_state_path(user['username'])
                    if replace_all:
                        new_state = patch
                    else:
                        cur_state = load_user_state(user['username'])
                        new_state = deep_merge_dict(cur_state, patch)
                    new_state['_updated_at'] = int(time.time())
                    atomic_write_json(state_path, new_state)
                self._send_json(200, {"status": "success", "updated_at": new_state['_updated_at']})
            except Exception as e:
                print(f"[UserState Error] 保存状态失败: {e}")
                self._send_json(500, {"status": "error", "message": str(e)})
            return

        # 1. 全量保存水系数据 (支持 Gzip 上传，原子写入 river_network.geojson)
        if clean_path == '/api/save_rivers':
            try:
                rivers_json = self._read_json_body()
                with SAVE_LOCK:
                    geojson_path = os.path.join(DATA_DIR, 'river_network.geojson')
                    incoming_feats = rivers_json.get('features', [])
                    has_secondary = any(int((f.get('properties') or {}).get('order') or 4) >= 3 for f in incoming_feats)
                    has_global = any((f.get('properties') or {}).get('dataset') == 'global_ne10m' for f in incoming_feats)
                    if (not has_secondary or not has_global) and os.path.exists(geojson_path):
                        try:
                            with open(geojson_path, 'r', encoding='utf-8') as ef:
                                existing = json.load(ef)
                            existing_feats = existing.get('features', [])
                            existing_ids = {str((f.get('properties') or {}).get('id') or f.get('id') or '') for f in incoming_feats}
                            merged_feats = list(incoming_feats)
                            if not has_secondary:
                                existing_sec = [f for f in existing_feats if int((f.get('properties') or {}).get('order') or 4) >= 3]
                                if existing_sec:
                                    for f in existing_sec:
                                        fid = str((f.get('properties') or {}).get('id') or f.get('id') or '')
                                        if fid not in existing_ids:
                                            merged_feats.append(f)
                                            existing_ids.add(fid)
                                    print(f"[API Guard] 已自动保留磁盘 {len(existing_sec)} 条 3~5 级支流！")
                            if not has_global and not rivers_json.get('allow_delete_global'):
                                existing_global = [f for f in existing_feats if (f.get('properties') or {}).get('dataset') == 'global_ne10m']
                                if existing_global:
                                    for f in existing_global:
                                        fid = str((f.get('properties') or {}).get('id') or f.get('id') or '')
                                        if fid not in existing_ids:
                                            merged_feats.append(f)
                                            existing_ids.add(fid)
                                    print(f"[API Guard] 已自动保留磁盘 {len(existing_global)} 条全球1-2级河流！")
                            rivers_json['features'] = merged_feats
                        except Exception as ge:
                            print(f"[API Guard] 保留水系检查异常: {ge}")
                    atomic_write_json(geojson_path, rivers_json)
                    invalidate_bundle_cache()
                _ensure_bundle_cache()
                features_count = len(rivers_json.get('features', []))
                print(f"[API] 成功持久化保存水系数据至 river_network.geojson！要素数: {features_count}, 新版本: {_BUNDLE_CACHE['version']}")
                self._send_json(200, {
                    "status": "success",
                    "message": "已永久持久化保存至服务器磁盘工程文件",
                    "features_count": features_count,
                    "bundle_version": _BUNDLE_CACHE['version']
                })
            except Exception as e:
                print(f"[API Error] 保存水系数据失败: {e}")
                self._send_json(500, {"status": "error", "message": str(e)})
            return

        # 2. 全量保存湖泊数据 (支持 Gzip 上传，原子写入 central_asia_lakes.geojson)
        if clean_path == '/api/save_lakes':
            try:
                lakes_json = self._read_json_body()
                with SAVE_LOCK:
                    geojson_path = os.path.join(DATA_DIR, 'central_asia_lakes.geojson')
                    atomic_write_json(geojson_path, lakes_json)
                    invalidate_bundle_cache()
                _ensure_bundle_cache()
                features_count = len(lakes_json.get('features', []))
                print(f"[API] 成功持久化保存湖泊数据至 central_asia_lakes.geojson！要素数: {features_count}, 新版本: {_BUNDLE_CACHE['version']}")
                self._send_json(200, {
                    "status": "success",
                    "message": "湖泊水库属性与样式已永久保存至服务器磁盘工程文件",
                    "features_count": features_count,
                    "bundle_version": _BUNDLE_CACHE['version']
                })
            except Exception as e:
                print(f"[API Error] 保存湖泊数据失败: {e}")
                self._send_json(500, {"status": "error", "message": str(e)})
            return

        # 3. 增量更新接口 (/api/patch_feature)
        if clean_path == '/api/patch_feature':
            try:
                body = self._read_json_body()
                layer = body.get('layer', 'river_network')
                feature_id = body.get('id')
                properties_patch = body.get('properties')
                geometry_patch = body.get('geometry')

                fname = LAYER_FILES.get(layer)
                if not fname or not feature_id:
                    self._send_json(400, {"status": "error", "message": "Invalid layer or missing feature id"})
                    return

                geojson_path = os.path.join(DATA_DIR, fname)
                with SAVE_LOCK:
                    with open(geojson_path, 'r', encoding='utf-8') as f:
                        fc = json.load(f)
                    updated = False
                    for feat in fc.get('features', []):
                        fid = (feat.get('properties') or {}).get('id') or feat.get('id')
                        if str(fid) == str(feature_id):
                            if properties_patch and isinstance(properties_patch, dict):
                                if 'properties' not in feat or not isinstance(feat['properties'], dict):
                                    feat['properties'] = {}
                                feat['properties'].update(properties_patch)
                            if geometry_patch and isinstance(geometry_patch, dict):
                                feat['geometry'] = geometry_patch
                            updated = True
                            break
                    if updated:
                        atomic_write_json(geojson_path, fc)
                        invalidate_bundle_cache()
                if updated:
                    _ensure_bundle_cache()

                self._send_json(200, {
                    "status": "success",
                    "updated": updated,
                    "id": feature_id,
                    "bundle_version": _BUNDLE_CACHE['version']
                })
            except Exception as e:
                self._send_json(500, {"status": "error", "message": str(e)})
            return

        # 4. 上传官方 GRDC 数据包 (.zip / .txt / .csv / .xlsx) 实时解析入库
        if clean_path == '/api/grdc_upload':
            try:
                from urllib.parse import urlparse, parse_qs
                qs = parse_qs(urlparse(self.path).query)
                raw_name = (qs.get('filename') or ['grdc_upload.zip'])[0]
                safe_name = os.path.basename(raw_name).replace('..', '_')
                raw_dir = os.path.join(DATA_DIR, 'grdc_raw')
                os.makedirs(raw_dir, exist_ok=True)
                content_length = int(self.headers.get('Content-Length', 0))
                buf = bytearray()
                while len(buf) < content_length:
                    chunk = self.rfile.read(min(content_length - len(buf), 65536))
                    if not chunk:
                        break
                    buf.extend(chunk)
                dest_path = os.path.join(raw_dir, safe_name)
                with open(dest_path, 'wb') as f:
                    f.write(buf)
                sys.path.insert(0, os.path.join(DIRECTORY, 'tools'))
                import import_grdc_data
                n_st, n_ts = import_grdc_data.import_from_raw_dir(raw_dir)
                with SAVE_LOCK:
                    invalidate_bundle_cache()
                _ensure_bundle_cache()
                self._send_json(200, {
                    "status": "success",
                    "stations_count": n_st,
                    "timeseries_count": n_ts,
                    "filename": safe_name
                })
            except Exception as e:
                self._send_json(500, {"status": "error", "message": str(e)})
            return

        super().do_POST()


class DualStackHTTPServer(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6

    def server_bind(self) -> None:
        try:
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        except (AttributeError, OSError):
            pass
        self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        super().server_bind()


def run_server() -> None:
    print("[WEFE DSS] 正在预热 GeoData Bundle 内存缓存...")
    t0 = time.time()
    gz_bytes, ver = build_geodata_bundle_bytes(accept_gzip=True, as_json=True)
    print(f"[WEFE DSS] 内存缓存预热完毕 (Ver: {ver}, Gzip 体积: {len(gz_bytes)/1024/1024:.2f} MB, 耗时: {time.time()-t0:.2f}s)")
    server = DualStackHTTPServer(('::', PORT), CustomRequestHandler)
    print(f"[WEFE DSS] 双栈安全服务已启动 (登录鉴权 + Gzip 动态 Bundle + 增量持久化):")
    print(f" -> IPv4: http://127.0.0.1:{PORT}/index.html")
    print(f" -> IPv6 / localhost: http://localhost:{PORT}/index.html")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[WEFE DSS] 服务安全停止。")
        server.server_close()


if __name__ == '__main__':
    run_server()
