#!/usr/bin/env python3
"""
WEFE 跨界流域数字孪生平台 — 提交前自动化质量校验脚本
校验项：
1. server.py 与 tools/*.py 的 Python 语法编译检查；
2. src/**/*.js 全部前端模块的 node --check 语法检查；
3. server.build_ui_bundle_bytes(False) 聚合打包与语法检查；
4. data/fao_grids/catalog.json 结构合法性及全部引用资源文件存在性；
5. 敏感文件与大文件 .gitignore 防护检查。
"""

import json
import py_compile
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def check_python_syntax() -> None:
    py_files = [ROOT / "server.py"] + sorted((ROOT / "tools").glob("*.py"))
    for p in py_files:
        py_compile.compile(str(p), doraise=True)
    print(f"[PASS] Python 语法检查通过 ({len(py_files)} 个文件)")


def check_js_syntax() -> None:
    js_files = sorted((ROOT / "src").rglob("*.js"))
    for p in js_files:
        subprocess.run(["node", "--check", str(p)], check=True)
    print(f"[PASS] 前端 JS 语法检查通过 ({len(js_files)} 个文件)")


def check_ui_bundle() -> None:
    sys.path.insert(0, str(ROOT))
    import server  # noqa: WPS433

    res = server.build_ui_bundle_bytes(False)
    data = res[0] if isinstance(res, tuple) else res
    with tempfile.NamedTemporaryFile(suffix=".js", delete=True) as tmp:
        tmp.write(data)
        tmp.flush()
        subprocess.run(["node", "--check", tmp.name], check=True)
    print(f"[PASS] UI Bundle 聚合打包与语法检查通过 ({len(data)} bytes)")


def check_raster_catalog() -> None:
    cat_path = ROOT / "data" / "fao_grids" / "catalog.json"
    cat = json.loads(cat_path.read_text(encoding="utf-8"))
    layers = cat.get("layers", {})
    assert isinstance(layers, dict) and len(layers) > 0, "catalog.json layers 为空"

    missing = []
    no_year = []
    for k, meta in layers.items():
        if not meta.get("year"):
            no_year.append(k)
        for field in ("raw_png_url", "png_url", "values_url"):
            rel = str(meta.get(field, "")).split("?")[0]
            if not rel or not (ROOT / rel).exists():
                missing.append(f"{k}.{field} -> {rel}")
    assert not missing, f"缺失栅格资源文件: {missing}"
    assert not no_year, f"以下栅格未标注 year 字段: {no_year}"
    print(f"[PASS] 专题栅格目录完整性检查通过 ({len(layers)} 套网格)")


def check_security_files() -> None:
    gi = ROOT / ".gitignore"
    assert gi.exists(), "缺少 .gitignore"
    txt = gi.read_text(encoding="utf-8")
    for req in ("auth_config.json", "user_states/", "data/raw/", "data/dem_tiles/"):
        assert req in txt, f".gitignore 缺少忽略规则: {req}"
    print("[PASS] .gitignore 敏感文件与大目录防护检查通过")


def main() -> int:
    try:
        check_python_syntax()
        check_js_syntax()
        check_ui_bundle()
        check_raster_catalog()
        check_security_files()
    except Exception as exc:
        print(f"[FAIL] 校验未通过: {exc}", file=sys.stderr)
        return 1
    print("\nALL CHECKS PASSED — 可以安全提交或合并代码。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
