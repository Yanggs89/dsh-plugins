# -*- coding: utf-8 -*-
"""数据源注册表：**新增一个数据源只改这一个文件**。

每个数据源声明四件事：
  1) 密钥（从 secrets.env 读哪些 key）
  2) 限流参数（和 telemetry 共用）
  3) 适配器工厂（真正发请求的对象）
  4) 结果标准化函数（统一成 DataFrame + 统一列名）

技能侧只通过 ``fetch(source, endpoint, **kwargs)`` 取数，不关心底层是
Tushare、问财还是 akshare，也不关心限流与重试。
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional

import pandas as pd

from kk_common.telemetry import SourceLimit, get_telemetry

# 统一列名：各数据源吐出来的字段先映射到这些规范名，再交给技能
CANONICAL_COLUMNS = {
    "trade_date": "trade_date",
    "date": "trade_date",
    "ts_code": "symbol",
    "code": "symbol",
    "close": "close",
    "open": "open",
    "high": "high",
    "low": "low",
    "vol": "volume",
    "volume": "volume",
    "amount": "amount",
    "pct_chg": "pct_change",
    "change": "pct_change",
}


def default_normalizer(frame: Any) -> pd.DataFrame:
    """把任意源的结果收敛成 DataFrame，并做一次列名归一。"""
    if frame is None:
        return pd.DataFrame()
    if isinstance(frame, pd.DataFrame):
        df = frame.copy()
    elif isinstance(frame, list):
        df = pd.DataFrame(frame)
    else:
        try:
            df = pd.DataFrame(frame)
        except Exception:
            return pd.DataFrame()
    rename = {c: CANONICAL_COLUMNS[c] for c in df.columns if c in CANONICAL_COLUMNS}
    if rename:
        df = df.rename(columns=rename)
    return df


@dataclass
class SourceSpec:
    name: str
    display: str
    env_keys: List[str] = field(default_factory=list)
    limit: Optional[SourceLimit] = None
    adapter_factory: Optional[Callable[[], Any]] = None
    normalizer: Callable[[Any], pd.DataFrame] = default_normalizer
    note: str = ""

    def configured(self) -> bool:
        """密钥是否齐全（不校验有效性）。"""
        if not self.env_keys:
            return True
        return all(os.environ.get(k, "").strip() for k in self.env_keys)


_SOURCES: Dict[str, SourceSpec] = {}


def register_source(spec: SourceSpec) -> SourceSpec:
    _SOURCES[spec.name] = spec
    if spec.limit is not None:
        get_telemetry().set_limit(spec.name, spec.limit)
    return spec


def get_source(name: str) -> SourceSpec:
    if name not in _SOURCES:
        raise KeyError(f"未注册的数据源：{name}（在 kk_common/source_registry.py 里注册）")
    return _SOURCES[name]


def list_sources() -> List[Dict[str, Any]]:
    out = []
    for spec in _SOURCES.values():
        out.append(
            {
                "name": spec.name,
                "display": spec.display,
                "env_keys": spec.env_keys,
                "configured": spec.configured(),
                "limit": spec.limit.as_dict() if spec.limit else None,
                "has_adapter": spec.adapter_factory is not None,
                "note": spec.note,
            }
        )
    return out


def fetch(source: str, endpoint: str, **kwargs) -> pd.DataFrame:
    """统一取数入口：校验 → 限流 → 适配器 → 标准化 → 记录。"""
    spec = get_source(source)
    if spec.adapter_factory is None:
        raise RuntimeError(f"{spec.display} 尚未安装适配器（source_registry 里 adapter_factory 为空）")

    telemetry = get_telemetry()

    def _invoke() -> Any:
        adapter = spec.adapter_factory()
        if hasattr(adapter, "request"):
            return adapter.request(endpoint, **kwargs)
        return adapter(endpoint, **kwargs)

    raw = telemetry.call(source, endpoint, _invoke, extra={"args": sorted(kwargs.keys())})
    return spec.normalizer(raw)


# ── 内置数据源注册（新增源照抄一段即可） ──────────────────────

def _tushare_adapter():
    from kk_common.finance_data_gateway import TushareDataAdapter

    return TushareDataAdapter()


def _wencai_adapter():
    from kk_common.iwencai_client import IWencaiClient  # type: ignore

    return IWencaiClient()


def _akshare_adapter():
    import akshare as ak  # type: ignore

    class _AkAdapter:
        def request(self, endpoint: str, **kwargs):
            fn = getattr(ak, endpoint, None)
            if fn is None:
                raise AttributeError(f"akshare 无接口 {endpoint}")
            return fn(**kwargs)

    return _AkAdapter()


register_source(
    SourceSpec(
        name="tushare",
        display="Tushare Pro",
        env_keys=["TUSHARE_TOKEN"],
        limit=SourceLimit(per_minute=180, max_concurrent=4, min_interval_ms=60),
        adapter_factory=_tushare_adapter,
        note="结构化行情/财务/因子主源",
    )
)
register_source(
    SourceSpec(
        name="wencai",
        display="同花顺问财",
        env_keys=["IWENCAI_API_KEY", "IWENCAI_BASE_URL"],
        limit=SourceLimit(per_minute=120, max_concurrent=3, min_interval_ms=100),
        adapter_factory=_wencai_adapter,
        note="自然语言查询：行情/公告/资讯/研报",
    )
)
register_source(
    SourceSpec(
        name="akshare",
        display="AKShare（免费）",
        env_keys=[],
        limit=SourceLimit(per_minute=300, max_concurrent=6, min_interval_ms=0),
        adapter_factory=_akshare_adapter,
        note="免费兜底源，无需密钥",
    )
)
