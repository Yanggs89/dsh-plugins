# -*- coding: utf-8 -*-
"""腾讯财经公开 K 线适配器（无需密钥）。

用途：Tushare 无权限（fund_daily / fut_daily 等）或限流时兜底。
已实测可用：
    个股日/周/月线、ETF 日线、指数日线

数据格式（腾讯 fqkline）：
    data.<code>.qfqday = [[date, open, close, high, low, volume], ...]
    注意顺序是 **开、收、高、低**，不是 OHLC 的标准顺序。

统一输出为 Tushare daily 风格的长表：
    ts_code, trade_date, open, high, low, close, vol, pct_chg, source

局限（诚实标注）：
  - 腾讯不提供 amount（成交额），该列留空而非编造
  - 只有前复权（qfq），与 Tushare 的原始价不同，跨源比较前必须确认复权口径
"""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from typing import List, Optional

import pandas as pd

UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Referer": "https://gu.qq.com/",
}
TIMEOUT = 15
BASE = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get"

# 内部频率 → 腾讯 param 里的周期词
FREQ = {"daily": "day", "weekly": "week", "monthly": "month"}
# 请求时多取一些，供区间过滤
OVERFETCH = 400


def _symbol(ts_code: str) -> str:
    """600519.SH → sh600519；000001.SZ → sz000001；510300.SH → sh510300"""
    code = str(ts_code).strip().upper()
    if "." in code:
        num, suffix = code.split(".", 1)
        if suffix == "HK":
            return f"hk{num.zfill(5)}"
        if suffix == "BJ":
            return f"bj{num.zfill(6)}"
        prefix = "sh" if suffix in ("SH", "SS") else "sz"
        return f"{prefix}{num}"
    num = code.zfill(6)
    prefix = "sh" if num.startswith(("6", "5", "9")) else "sz"
    return f"{prefix}{num}"


def _fetch_raw(symbol: str, freq: str = "daily", limit: int = OVERFETCH) -> List[list]:
    param = f"{symbol},{FREQ.get(freq, 'day')},,,{max(1, limit)},qfq"
    url = BASE + "?" + urllib.parse.urlencode({"param": param})
    req = urllib.request.Request(url, headers=UA)
    raw = urllib.request.urlopen(req, timeout=TIMEOUT).read().decode("utf-8", "ignore")
    payload = json.loads(raw)
    data = payload.get("data") or {}
    node = data.get(symbol) or {}
    # 键名随复权方式变化：qfqday / day / qfqweek / week ...
    for key in (f"qfq{FREQ.get(freq, 'day')}", FREQ.get(freq, "day")):
        rows = node.get(key)
        if isinstance(rows, list) and rows:
            return rows
    return []


def _to_frame(rows: List[list], ts_code: str, freq: str) -> pd.DataFrame:
    records = []
    prev_close = None
    for row in rows:
        if len(row) < 5:
            continue
        day = str(row[0]).replace("-", "")
        try:
            open_ = float(row[1])
            close = float(row[2])   # 腾讯顺序：开、收、高、低
            high = float(row[3])
            low = float(row[4])
        except (TypeError, ValueError):
            continue
        vol = None
        if len(row) > 5:
            try:
                vol = float(row[5])
            except (TypeError, ValueError):
                vol = None
        pct = None
        if prev_close:
            pct = round((close - prev_close) / prev_close * 100, 4)
        records.append(
            {
                "ts_code": ts_code,
                "trade_date": day,
                "open": round(open_, 3),
                "high": round(high, 3),
                "low": round(low, 3),
                "close": round(close, 3),
                "vol": vol,
                "pct_chg": pct,
                "source": "tencent",
            }
        )
        prev_close = close
    if not records:
        return pd.DataFrame(columns=["ts_code", "trade_date", "open", "high", "low", "close", "vol", "pct_chg", "source"])
    df = pd.DataFrame(records).drop_duplicates(subset=["trade_date"]).sort_values("trade_date")
    return df.reset_index(drop=True)


def _fetch(ts_code: str, freq: str, start_date=None, end_date=None, limit: int = OVERFETCH) -> pd.DataFrame:
    if not ts_code:
        raise ValueError("腾讯 K 线需要 ts_code")
    symbol = _symbol(ts_code)
    rows = _fetch_raw(symbol, freq, limit)
    df = _to_frame(rows, ts_code, freq)
    if df.empty:
        return df
    if start_date:
        df = df[df["trade_date"] >= str(start_date)]
    if end_date:
        df = df[df["trade_date"] <= str(end_date)]
    return df.reset_index(drop=True)


def fetch_daily(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    return _fetch(ts_code, "daily", start_date, end_date)


def fetch_weekly(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    return _fetch(ts_code, "weekly", start_date, end_date)


def fetch_monthly(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    return _fetch(ts_code, "monthly", start_date, end_date)


def fetch_fund_daily(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    """ETF / 基金日线（Tushare fund_daily 当前账号无权限）。"""
    return _fetch(ts_code, "daily", start_date, end_date)


def fetch_index_daily(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    """指数日线（腾讯支持 sh000300 这类代码）。"""
    return _fetch(ts_code, "daily", start_date, end_date)



def fetch_hk_daily(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    """港股日线（腾讯支持 hk 前缀，如 hk00700）。"""
    return _fetch(ts_code, "daily", start_date, end_date)


def fetch_bse_daily(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    """北交所日线；腾讯实测返回空，仅作占位，实际由 sina_adapter 兜底。"""
    return _fetch(ts_code, "daily", start_date, end_date)

FETCHERS = {
    "daily": fetch_daily,
    "weekly": fetch_weekly,
    "monthly": fetch_monthly,
    "fund_daily": fetch_fund_daily,
    "index_daily": fetch_index_daily,
    "pro_bar": fetch_daily,
    "hk_daily": fetch_hk_daily,
    "bse_daily": fetch_bse_daily,
}
