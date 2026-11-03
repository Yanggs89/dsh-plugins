# -*- coding: utf-8 -*-
"""降级链：主源失败或返回空时，按序切到备源。

配置分三层（新增接口不会漏配）：

  1) CHAINS        —— 精确接口的链（优先级最高）
  2) FAMILY_RULES  —— 按接口族批量配置，覆盖网关全部 58 个接口
  3) ADAPTERS_READY —— 备源真正实现了转换器的接口

`chain_of()` 解析顺序：CHAINS → FAMILY_RULES → 默认 ["tushare"]。
`coverage()` 给出每个接口的状态：
    active   —— 声明了备源且转换器已实现，真能降级
    planned  —— 声明了备源但转换器未实现（运行时自动跳过，等价单源）
    single   —— 单源接口，本就没有备源

每次尝试都经 telemetry 记账，降级全过程在 calls JSONL 里可回放。
"""
from __future__ import annotations

import fnmatch
from typing import Any, Callable, Dict, List, Optional, Tuple

import pandas as pd

from kk_common.telemetry import get_telemetry

# ── 1. 精确接口链（优先级最高） ──────────────────────────────
CHAINS: Dict[str, List[str]] = {
    # 行情类：Tushare 有限流/无权限时，问财与腾讯逐级兜底
    "daily": ["tushare", "wencai", "tencent"],
    "weekly": ["tushare", "wencai", "tencent"],
    "monthly": ["tushare", "wencai", "tencent"],
    "fund_daily": ["tushare", "wencai", "tencent"],
    "index_daily": ["tushare", "wencai", "tencent"],
    "pro_bar": ["tushare", "tencent"],
    "moneyflow": ["tushare", "wencai", "eastmoney"],
    "index_basic": ["tushare", "wencai"],
    # 财务类：Tushare 无权限，东财 datacenter 可用
    "income": ["tushare", "eastmoney"],
    "balancesheet": ["tushare", "eastmoney"],
    "cashflow": ["tushare", "eastmoney"],
    "fina_indicator": ["tushare", "eastmoney"],
    "dividend": ["tushare", "eastmoney"],
    # 榜单/资金：东财可给，但 hsgt 口径是成交额（非净买入）
    "top_list": ["tushare", "eastmoney"],
    "hsgt": ["tushare", "eastmoney"],
    "fund_basic": ["tushare", "eastmoney"],
    "fund_nav": ["tushare", "eastmoney"],
    # 新品种：Tushare 覆盖不到，走公开源
    "fut_daily": ["tushare", "sina"],
    "bse_daily": ["sina"],
    "hk_daily": ["tencent", "sina"],
    # 成分股与权重无法按历史时点回溯，问财拿不到，明确单源
    "index_member": ["tushare"],
    "index_weight": ["tushare"],
}

# ── 2. 接口族规则（通配模式，链） ────────────────────────────
FAMILY_RULES: List[Tuple[str, List[str]]] = [
    ("daily", ["tushare", "wencai"]),
    ("weekly", ["tushare", "wencai"]),
    ("monthly", ["tushare", "wencai"]),
    ("pro_bar", ["tushare"]),
    ("stk_mins", ["tushare"]),
    ("index_*", ["tushare", "wencai"]),
    ("sw_daily", ["tushare"]),
    ("fund_*", ["tushare"]),
    ("fut_*", ["tushare"]),
    ("opt_*", ["tushare"]),
    ("income", ["tushare"]),
    ("balancesheet", ["tushare"]),
    ("cashflow", ["tushare"]),
    ("fina_*", ["tushare"]),
    ("dividend", ["tushare"]),
    ("moneyflow*", ["tushare"]),
    ("hsgt*", ["tushare"]),
    ("margin*", ["tushare"]),
    ("cyq_chips", ["tushare"]),
    ("top_list", ["tushare"]),
    ("top_inst", ["tushare"]),
    ("limit_list*", ["tushare"]),
    ("top10_*", ["tushare"]),
    ("stk_holder*", ["tushare"]),
    ("shibor*", ["tushare"]),
    # 单源：全市场基础表，问财给不了等价整表
    ("stock_basic", ["tushare"]),
    ("trade_cal", ["tushare"]),
    ("industry", ["tushare"]),
    ("namechange", ["tushare"]),
    ("hs_const", ["tushare"]),
    ("stock_company", ["tushare"]),
    ("report_rc", ["tushare"]),
    ("stk_surv", ["tushare"]),
]

# ── 3. 备源转换器已就绪的接口 ────────────────────────────────
ADAPTERS_READY: Dict[str, set] = {
    "tushare": set(),
    "wencai": {"index_daily", "index_basic", "daily", "fund_daily", "weekly", "monthly", "moneyflow"},
    # 免费公开接口（无需密钥）：Tushare 无权限、问财也给不了时的最后兜底
    "eastmoney": {"moneyflow", "income", "balancesheet", "cashflow", "fina_indicator", "dividend", "top_list", "hsgt", "fund_basic", "fund_nav"},
    "tencent": {"daily", "weekly", "monthly", "fund_daily", "index_daily", "pro_bar", "hk_daily"},
    "sina": {"fut_daily", "bse_daily", "hk_daily"},
}

DEFAULT_CHAIN = ["tushare"]

_HANDLERS: Dict[str, Callable[..., pd.DataFrame]] = {}
_KNOWN_ENDPOINTS: set = set()


def register_handler(source: str, fn: Callable[..., pd.DataFrame]) -> None:
    _HANDLERS[source] = fn


def register_endpoints(endpoints) -> None:
    _KNOWN_ENDPOINTS.update(endpoints)


def chain_of(endpoint: str) -> List[str]:
    if endpoint in CHAINS:
        return list(CHAINS[endpoint])
    for pattern, chain in FAMILY_RULES:
        if fnmatch.fnmatchcase(endpoint, pattern):
            return list(chain)
    return list(DEFAULT_CHAIN)


def ready_sources(endpoint: str) -> List[str]:
    """该接口真正可用的源（主源 + 已实现转换器的备源）。"""
    out = []
    for source in chain_of(endpoint):
        if source == "tushare" or endpoint in ADAPTERS_READY.get(source, set()):
            out.append(source)
    return out


class AllSourcesFailed(RuntimeError):
    """降级链全部源都失败（异常或空表）。

    与「真无数据」的区别：真无数据是某个源调用成功、只是没记录；
    这里是所有源都没能正常返回。上层必须区分这两种情况，
    否则限流/无权限会被伪装成「这个接口没数据」。
    """

    def __init__(self, endpoint: str, failures):
        self.endpoint = endpoint
        self.failures = list(failures)
        detail = "；".join(f"{s}: {why}" for s, why in self.failures) or "无可用源"
        super().__init__(f"{endpoint} 全部数据源失败 → {detail}")


def _is_empty(result: Any) -> bool:
    if result is None:
        return True
    if isinstance(result, pd.DataFrame):
        return result.empty
    try:
        return len(result) == 0
    except Exception:
        return False


def fetch(
    endpoint: str,
    handlers: Optional[Dict[str, Callable[..., pd.DataFrame]]] = None,
    raise_on_all_failed: bool = False,
    **kwargs: Any,
) -> Tuple[pd.DataFrame, str]:
    """按降级链取数，返回 (DataFrame, 实际生效的源)。

    raise_on_all_failed=True 时，如果**所有源都失败**（异常或空表），
    抛 AllSourcesFailed，而不是静默返回空表——这样限流/无权限不会被
    伪装成「该接口没数据」。默认 False 以保持向后兼容。
    """
    tele = get_telemetry()
    pool = handlers if handlers is not None else _HANDLERS
    failures: List[Tuple[str, str]] = []
    tried = 0
    for source in ready_sources(endpoint):
        handler = pool.get(source)
        if handler is None:
            continue
        tried += 1
        try:
            result = tele.call(
                source,
                endpoint,
                lambda h=handler, s=source: h(endpoint=endpoint, **kwargs),
                empty_when=_is_empty,
                extra={"fallback": True},
            )
        except Exception as exc:  # noqa: BLE001
            failures.append((source, f"{type(exc).__name__}: {str(exc)[:120]}"))
            continue
        if _is_empty(result):
            failures.append((source, "返回空表"))
            continue
        return result, source

    if raise_on_all_failed and tried > 0:
        raise AllSourcesFailed(endpoint, failures)
    return pd.DataFrame(), ""


def coverage(endpoints: Optional[List[str]] = None) -> Dict[str, Dict[str, Any]]:
    if endpoints is None:
        endpoints = sorted(_KNOWN_ENDPOINTS)
    out = {}
    for endpoint in endpoints:
        chain = chain_of(endpoint)
        ready = ready_sources(endpoint)
        if len(chain) == 1 and chain[0] == "tushare":
            status = "single"
        elif len(ready) > 1:
            status = "active"
        else:
            status = "planned"
        out[endpoint] = {
            "chain": chain,
            "ready": ready,
            "status": status,
            "missing": [s for s in chain if s not in ready],
        }
    return out


def describe() -> Dict[str, Any]:
    counts = {"active": 0, "planned": 0, "single": 0}
    for info in coverage().values():
        counts[info["status"]] = counts.get(info["status"], 0) + 1
    return {"chains": {k: list(v) for k, v in CHAINS.items()}, "default": DEFAULT_CHAIN, "counts": counts}

def preflight(endpoints) -> Dict[str, Any]:
    """技能可用性预检：跑之前先看它依赖的接口有没有可用的源。

    典型场景：etf-analysis 依赖 fund_basic，但该接口在你账号下无权限、
    也没有免费兜底，那么技能跑完只会返回空清单——预检能提前拦住。

    返回 {ok: bool, missing: [...], detail: {endpoint: {...}}}
    """
    cov = coverage()
    detail = {}
    missing = []
    for ep in endpoints:
        info = cov.get(ep)
        if info is None:
            detail[ep] = {"status": "unknown", "chain": [], "ready": []}
            missing.append(ep)
            continue
        detail[ep] = info
        if info.get("status") == "single" or not info.get("ready"):
            missing.append(ep)
    return {"ok": not missing, "missing": missing, "detail": detail}


def caliber_note(source: str, adjust: str = "", sample: str = "", extra: str = "") -> str:
    """生成标准口径标注块，强制每份产物都能自证数据来源与限制。

    用法：caliber_note("腾讯前复权", "前复权", "783 只 A 股大中盘")
    """
    parts = [f"数据源：{source}"]
    if adjust:
        parts.append(f"价格口径：{adjust}")
    if sample:
        parts.append(f"样本域：{sample}")
    if extra:
        parts.append(extra)
    return " · ".join(parts)
