# -*- coding: utf-8 -*-
"""凭据加载：为 kk_common 提供统一的 secrets.env 解析与注入。

背景
----
技能原先只依赖 ``python-dotenv`` 的无参 ``load_dotenv()``，它仅扫描**当前工作目录**
的 ``.env``。而本机凭据文件名为 ``secrets.env``、且位于插件数据根下，因此
技能实际上从来没有真正加载过凭据（此前能跑是因为会话里手动注入了环境变量）。

查找顺序（先命中先用，已存在的环境变量不被覆盖）
------------------------------------------------
1. ``$DSH_INVEST_HOME/secrets.env``          显式指定（便于测试/多环境）
2. ``<home>/dsh-invest-workbench/secrets.env``  本插件数据根（推荐位置）
3. ``<home>/dsh-skills-stock/secrets.env``      旧插件数据根（兼容回退）

``<home>`` 按 ``$QILIN_HOME → $DSH_HOME → ~/.dsh`` 解析。
"""
from __future__ import annotations

import os
import threading
from typing import Dict, List, Optional, Tuple

_LOADED = False
_LOCK = threading.Lock()
_CACHE: Dict[str, Optional[str]] = {"path": None}


def resolve_home() -> str:
    for key in ("QILIN_HOME", "DSH_HOME"):
        value = os.environ.get(key)
        if value and value.strip():
            return value.strip()
    return os.path.join(os.path.expanduser("~"), ".dsh")


def candidate_paths() -> List[str]:
    home = resolve_home()
    paths = []
    explicit = os.environ.get("DSH_INVEST_HOME")
    if explicit and explicit.strip():
        paths.append(os.path.join(explicit.strip(), "secrets.env"))
    paths.append(os.path.join(home, "dsh-invest-workbench", "secrets.env"))
    paths.append(os.path.join(home, "dsh-skills-stock", "secrets.env"))
    return paths


def parse_env_file(path: str) -> Dict[str, str]:
    """解析 KEY=VALUE 文本，忽略注释与空行，去掉成对引号。"""
    out: Dict[str, str] = {}
    with open(path, encoding="utf-8", errors="replace") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            if "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
                value = value[1:-1]
            if key:
                out[key] = value
    return out


def find_credentials_file() -> Optional[str]:
    for path in candidate_paths():
        if os.path.isfile(path):
            return path
    return None


def load_credentials(force: bool = False) -> Optional[str]:
    """把 secrets.env 注入 os.environ（不覆盖已有值），返回命中的文件路径。"""
    global _LOADED
    with _LOCK:
        if _LOADED and not force:
            return _CACHE["path"]
        path = find_credentials_file()
        _CACHE["path"] = path
        _LOADED = True
        if path is None:
            return None
        try:
            values = parse_env_file(path)
        except Exception:
            return path
        for key, value in values.items():
            if value and not os.environ.get(key):
                os.environ[key] = value
        return path


def credentials_status() -> Dict[str, object]:
    """报告凭据状态（只报 key 是否存在，绝不返回值）。"""
    path = load_credentials()
    keys = ["TUSHARE_TOKEN", "IWENCAI_API_KEY", "IWENCAI_BASE_URL"]
    if path and os.path.isfile(path):
        try:
            parsed = parse_env_file(path)
        except Exception:
            parsed = {}
        keys = sorted(set(keys) | set(parsed.keys()))
    return {
        "file": path,
        "exists": path is not None,
        "keys": {k: bool(os.environ.get(k)) for k in keys},
        "candidates": candidate_paths(),
    }


if __name__ == "__main__":
    import json

    print(json.dumps(credentials_status(), ensure_ascii=False, indent=2))
