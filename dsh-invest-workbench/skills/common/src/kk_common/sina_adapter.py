# -*- coding: utf-8 -*-
"""新浪财经公开接口适配器（无需密钥）。

补三块 Tushare 拿不到的：
  1. 北交所日线      bj430047 / bj920002
  2. 期货日线        IF0（主力连续）/ IF2512（具体合约）/ RB0
  3. 港股日线        hk00700

接口差异（重要，不是笔误）：
  - 股票/北交所/港股 走 `CN_MarketData.getKLineData`，返回 [{day, open, high, low, close, volume}]
  - 期货走 `InnerFuturesNewService.getDailyKLine`（jsonp 包裹），返回 [{d, o, h, l, c, v, p, s}]
    p = 持仓量，s = 结算价

统一输出：ts_code / trade_date / open / high / low / close / vol / pct_chg / source
"""
from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from typing import List, Optional

import pandas as pd

UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Referer": "https://finance.sina.com.cn/",
}
TIMEOUT = 15

KLINE_API = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData"
FUT_API = "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_=/InnerFuturesNewService.getDailyKLine"

COLUMNS = ["ts_code", "trade_date", "open", "high", "low", "close", "vol", "pct_chg", "source"]


def _http(url: str) -> str:
    req = urllib.request.Request(url, headers=UA)
    return urllib.request.urlopen(req, timeout=TIMEOUT).read().decode("utf-8", "ignore")


def _strip_jsonp(text: str) -> str:
    """新浪期货返回 /*<script>..*/\nvar _=([{...}]); 结尾带分号，必须单独处理。"""
    s = text.strip()
    m = re.search(r"=\s*\(\s*(\[.*\])\s*\)\s*;?\s*$", s, re.S)
    if m:
        return m.group(1)
    i = s.find("([")
    j = s.rfind("])")
    if i != -1 and j > i:
        return s[i + 2: j + 2]
    return s


def _symbol_sina(ts_code: str, market: str) -> str:
    """600519.SH → sh600519；430047.BJ → bj430047；00700.HK → hk00700"""
    code = str(ts_code).strip().upper()
    if "." in code:
        num, suffix = code.split(".", 1)
        suffix = suffix.upper()
        if suffix in ("BJ",):
            return f"bj{num.zfill(6)}"
        if suffix in ("HK",):
            return f"hk{num.zfill(5)}"
        prefix = "sh" if suffix in ("SH", "SS") else "sz"
        return f"{prefix}{num.zfill(6)}"
    num = code
    if market == "bse":
        return f"bj{num.zfill(6)}"
    if market == "hk":
        return f"hk{num.zfill(5)}"
    prefix = "sh" if num.startswith(("6", "5", "9")) else "sz"
    return f"{prefix}{num.zfill(6)}"


def _frame_from_kline(rows: List[dict], ts_code: str) -> pd.DataFrame:
    records = []
    prev = None
    for row in rows:
        day = str(row.get("day") or "").replace("-", "")
        if not day:
            continue
        try:
            open_ = float(row.get("open"))
            high = float(row.get("high"))
            low = float(row.get("low"))
            close = float(row.get("close"))
        except (TypeError, ValueError):
            continue
        vol = None
        try:
            vol = float(row.get("volume"))
        except (TypeError, ValueError):
            vol = None
        pct = round((close - prev) / prev * 100, 4) if prev else None
        records.append({
            "ts_code": ts_code, "trade_date": day,
            "open": round(open_, 3), "high": round(high, 3),
            "low": round(low, 3), "close": round(close, 3),
            "vol": vol, "pct_chg": pct, "source": "sina",
        })
        prev = close
    if not records:
        return pd.DataFrame(columns=COLUMNS)
    df = pd.DataFrame(records).drop_duplicates(subset=["trade_date"]).sort_values("trade_date")
    return df.reset_index(drop=True)


def _fetch_kline(ts_code: str, market: str, start_date=None, end_date=None, datalen: int = 400) -> pd.DataFrame:
    symbol = _symbol_sina(ts_code, market)
    url = KLINE_API + "?" + urllib.parse.urlencode({"symbol": symbol, "scale": "240", "datalen": str(datalen)})
    text = _http(url)
    if not text.strip().startswith("["):
        return pd.DataFrame(columns=COLUMNS)
    rows = json.loads(text)
    df = _frame_from_kline(rows, ts_code)
    if df.empty:
        return df
    if start_date:
        df = df[df["trade_date"] >= str(start_date)]
    if end_date:
        df = df[df["trade_date"] <= str(end_date)]
    return df.reset_index(drop=True)


def fetch_bse_daily(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    """北交所日线。Tushare daily 不含北交所，腾讯也不返回 bj 代码。"""
    return _fetch_kline(ts_code, "bse", start_date, end_date)


def fetch_hk_daily(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    """港股日线。

    新浪对 hk 前缀返回 null，实测只有腾讯可用，故转交腾讯适配器。
    """
    from kk_common import tencent_adapter
    return tencent_adapter.fetch_hk_daily(ts_code, start_date=start_date, end_date=end_date)


def fetch_fut_daily(ts_code: str, start_date=None, end_date=None, **kwargs) -> pd.DataFrame:
    """期货日线（新浪期货接口）。

    ts_code 支持：IF0 / IF2512 / RB0，或 IF2512.CFX（会去掉后缀）。
    """
    raw = str(ts_code).strip().upper()
    symbol = raw.split(".")[0] if "." in raw else raw
    url = FUT_API + "?" + urllib.parse.urlencode({"symbol": symbol})
    text = _strip_jsonp(_http(url))
    if not text.strip().startswith("["):
        return pd.DataFrame(columns=COLUMNS)
    rows = json.loads(text)
    records = []
    prev = None
    for row in rows:
        day = str(row.get("d") or "").replace("-", "")
        if not day:
            continue
        try:
            open_ = float(row.get("o")); high = float(row.get("h"))
            low = float(row.get("l")); close = float(row.get("c"))
        except (TypeError, ValueError):
            continue
        vol = None
        try:
            vol = float(row.get("v"))
        except (TypeError, ValueError):
            vol = None
        pct = round((close - prev) / prev * 100, 4) if prev else None
        records.append({
            "ts_code": raw, "trade_date": day,
            "open": round(open_, 3), "high": round(high, 3),
            "low": round(low, 3), "close": round(close, 3),
            "vol": vol, "pct_chg": pct, "source": "sina",
        })
        prev = close
    if not records:
        return pd.DataFrame(columns=COLUMNS)
    df = pd.DataFrame(records).drop_duplicates(subset=["trade_date"]).sort_values("trade_date")
    if start_date:
        df = df[df["trade_date"] >= str(start_date)]
    if end_date:
        df = df[df["trade_date"] <= str(end_date)]
    return df.reset_index(drop=True)



def fetch_daily_sina(ts_code: str, start_date=None, end_date=None, datalen: int = 800, **kwargs) -> pd.DataFrame:
    """通用 A 股/可转债日线（新浪）。

    datalen 最大约 1000，800 足够覆盖 3 年。转债与正股都走这里。
    """
    code = str(ts_code).strip().upper()
    if code.endswith(".SH"):
        market = "sh"
    elif code.endswith(".SZ"):
        market = "sz"
    elif code.endswith(".BJ"):
        market = "bse"
    else:
        market = "sh" if code.zfill(6).startswith(("6", "5", "9", "11")) else "sz"
    return _fetch_kline(ts_code, market, start_date, end_date, datalen=datalen)

FETCHERS = {
    "bse_daily": fetch_bse_daily,
    "hk_daily": fetch_hk_daily,
    "fut_daily": fetch_fut_daily,
    "ashare_daily": fetch_daily_sina,
}
