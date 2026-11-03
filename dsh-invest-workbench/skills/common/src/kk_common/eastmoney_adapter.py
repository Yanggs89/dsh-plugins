# -*- coding: utf-8 -*-
"""东方财富免费公开接口适配器（无需密钥）。

用途：Tushare 接口无权限 / 问财给不了时，用公开接口兜底。
当前实现：
    fetch_moneyflow  个股/指数资金流历史（主力/小单/中单/大单/超大单）
    fetch_quote      单点实时报价（现价、涨跌幅、主力净流入）

字段统一成与 Tushare 接近的长表，交给 fallback 链消费。
"""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from typing import Optional

import pandas as pd

UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Referer": "https://quote.eastmoney.com/",
}
TIMEOUT = 12


def _secid(ts_code: str) -> str:
    """600519.SH → 1.600519；000001.SZ → 0.000001"""
    code = str(ts_code).strip().upper()
    if "." in code:
        num, suffix = code.split(".", 1)
        market = "1" if suffix in ("SH", "SS") else "0"
        return f"{market}.{num}"
    num = code.zfill(6)
    market = "1" if num.startswith(("6", "5", "9")) else "0"
    return f"{market}.{num}"


def _get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=UA)
    raw = urllib.request.urlopen(req, timeout=TIMEOUT).read().decode("utf-8", "ignore")
    return json.loads(raw)


def _to_float(value, default=None):
    try:
        return float(value)
    except Exception:
        return default


def fetch_moneyflow(
    ts_code: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 60,
) -> pd.DataFrame:
    """个股/指数资金流历史。

    东财 klines 每行：日期, 主力净流入(元), 小单净流入, 中单净流入, 大单净流入, 超大单净流入
    返回：trade_date(YYYYMMDD), net_mf_amount(万元), buy_elg_amount(万元), source
    """
    if not ts_code:
        raise ValueError("东财资金流需要 ts_code")
    secid = _secid(ts_code)
    url = (
        "https://push2.eastmoney.com/api/qt/stock/fflow/kline/get?"
        + urllib.parse.urlencode(
            {
                "secid": secid,
                "lmt": max(1, min(int(limit), 500)),
                "klt": "101",
                "fields1": "f1,f2,f3,f7",
                "fields2": "f51,f52,f53,f54,f55,f56,f57",
            }
        )
    )
    payload = _get_json(url)
    data = payload.get("data") or {}
    klines = data.get("klines") or []
    rows = []
    for line in klines:
        parts = str(line).split(",")
        if len(parts) < 6:
            continue
        trade_date = parts[0].replace("-", "")
        main_net = _to_float(parts[1])          # 主力净流入（元）
        huge_net = _to_float(parts[5]) if len(parts) > 5 else None  # 超大单净流入
        if main_net is None:
            continue
        rows.append(
            {
                "trade_date": trade_date,
                "net_mf_amount": round(main_net / 10000.0, 2),      # 元 → 万元
                "buy_elg_amount": round(huge_net / 10000.0, 2) if huge_net is not None else None,
                "ts_code": ts_code,
                "source": "eastmoney",
            }
        )
    if not rows:
        return pd.DataFrame(columns=["trade_date", "net_mf_amount", "buy_elg_amount", "ts_code", "source"])
    df = pd.DataFrame(rows).drop_duplicates(subset=["trade_date"]).sort_values("trade_date")
    if start_date:
        df = df[df["trade_date"] >= start_date]
    if end_date:
        df = df[df["trade_date"] <= end_date]
    return df.reset_index(drop=True)


def fetch_quote(ts_code: str) -> pd.DataFrame:
    """单点实时报价（现价 / 涨跌幅 / 主力净流入）。"""
    if not ts_code:
        raise ValueError("东财报价需要 ts_code")
    secid = _secid(ts_code)
    url = (
        "https://push2.eastmoney.com/api/qt/stock/get?"
        + urllib.parse.urlencode(
            {"secid": secid, "fields": "f43,f57,f58,f62,f170,f47"}
        )
    )
    payload = _get_json(url)
    d = payload.get("data") or {}
    if not d:
        return pd.DataFrame(columns=["ts_code", "price", "pct_change", "main_net_inflow", "source"])
    # f43 现价（分）、f170 涨跌幅（0.01%）、f62 主力净流入（元）
    price = _to_float(d.get("f43"))
    pct = _to_float(d.get("f170"))
    net = _to_float(d.get("f62"))
    return pd.DataFrame(
        [
            {
                "ts_code": ts_code,
                "name": d.get("f58"),
                "price": round(price / 100.0, 2) if price is not None else None,
                "pct_change": round(pct / 100.0, 2) if pct is not None else None,
                "main_net_inflow": round(net / 10000.0, 2) if net is not None else None,
                "source": "eastmoney",
            }
        ]
    )


FETCHERS = {
    "moneyflow": fetch_moneyflow,
}

# ── 财务数据（东财 datacenter，Tushare 当前账号全部无权限）────────────
FIN_BASE = "https://datacenter-web.eastmoney.com/api/data/v1/get"
FIN_HEADERS = {"User-Agent": "Mozilla/5.0", "Referer": "https://data.eastmoney.com/"}

FIN_REPORTS = {
    "income": "RPT_DMSK_FN_INCOME",
    "balancesheet": "RPT_DMSK_FN_BALANCE",
    "cashflow": "RPT_DMSK_FN_CASHFLOW",
    "fina_indicator": "RPT_F10_FINANCE_MAINFINADATA",
    "dividend": "RPT_SHAREBONUS_DET",
}


def _fin_fetch(report: str, ts_code: str, limit: int = 8) -> pd.DataFrame:
    code = str(ts_code).split(".")[0].zfill(6)
    url = FIN_BASE + "?" + urllib.parse.urlencode({
        "reportName": report, "columns": "ALL",
        "filter": f'(SECURITY_CODE="{code}")',
        "pageNumber": "1", "pageSize": str(max(1, min(limit, 50))),
        "sortColumns": "REPORT_DATE", "sortTypes": "-1",
        "source": "WEB", "client": "WEB",
    })
    req = urllib.request.Request(url, headers=FIN_HEADERS)
    payload = json.loads(urllib.request.urlopen(req, timeout=TIMEOUT).read().decode("utf-8", "ignore"))
    rows = ((payload.get("result") or {}).get("data")) or []
    return pd.DataFrame(rows)


def _norm_date(value) -> str:
    return str(value or "")[:10].replace("-", "")


def fetch_income(ts_code: str, start_date=None, end_date=None, limit: int = 8, **kwargs) -> pd.DataFrame:
    """利润表：映射到 Tushare income 的核心字段。"""
    raw = _fin_fetch(FIN_REPORTS["income"], ts_code, limit)
    if raw.empty:
        return pd.DataFrame()
    out = pd.DataFrame({
        "ts_code": ts_code,
        "end_date": raw["REPORT_DATE"].map(_norm_date),
        "ann_date": raw.get("NOTICE_DATE", pd.Series(dtype=str)).map(_norm_date),
        "revenue": raw.get("TOTAL_OPERATE_INCOME"),
        "total_profit": raw.get("TOTAL_PROFIT"),
        "operate_profit": raw.get("OPERATE_PROFIT"),
        "n_income": raw.get("PARENT_NETPROFIT"),
        "n_income_attr_p": raw.get("PARENT_NETPROFIT"),
        "source": "eastmoney",
    })
    return out.sort_values("end_date").reset_index(drop=True)


def fetch_balancesheet(ts_code: str, start_date=None, end_date=None, limit: int = 8, **kwargs) -> pd.DataFrame:
    raw = _fin_fetch(FIN_REPORTS["balancesheet"], ts_code, limit)
    if raw.empty:
        return pd.DataFrame()
    out = pd.DataFrame({
        "ts_code": ts_code,
        "end_date": raw["REPORT_DATE"].map(_norm_date),
        "total_assets": raw.get("TOTAL_ASSETS"),
        "total_liab": raw.get("TOTAL_LIABILITIES"),
        "total_hldr_eqy_exc_min_int": raw.get("TOTAL_PARENT_EQUITY"),
        "source": "eastmoney",
    })
    return out.sort_values("end_date").reset_index(drop=True)


def fetch_cashflow(ts_code: str, start_date=None, end_date=None, limit: int = 8, **kwargs) -> pd.DataFrame:
    raw = _fin_fetch(FIN_REPORTS["cashflow"], ts_code, limit)
    if raw.empty:
        return pd.DataFrame()
    out = pd.DataFrame({
        "ts_code": ts_code,
        "end_date": raw["REPORT_DATE"].map(_norm_date),
        "n_cashflow_act": raw.get("NETCASH_OPERATE"),
        "n_cashflow_inv_act": raw.get("NETCASH_INVEST"),
        "n_cash_flows_fnc_act": raw.get("NETCASH_FINANCE"),
        "source": "eastmoney",
    })
    return out.sort_values("end_date").reset_index(drop=True)


def fetch_fina_indicator(ts_code: str, start_date=None, end_date=None, limit: int = 8, **kwargs) -> pd.DataFrame:
    raw = _fin_fetch(FIN_REPORTS["fina_indicator"], ts_code, limit)
    if raw.empty:
        return pd.DataFrame()
    keep = [c for c in ("REPORT_DATE", "EPSJB", "BPS", "ROEJQ", "XSMLL", "XSJLL", "ZCFZL") if c in raw.columns]
    out = raw[keep].copy()
    out.insert(0, "ts_code", ts_code)
    if "REPORT_DATE" in out.columns:
        out["end_date"] = out["REPORT_DATE"].map(_norm_date)
        out = out.drop(columns=["REPORT_DATE"])
    out["source"] = "eastmoney"
    return out.sort_values("end_date").reset_index(drop=True)


def fetch_dividend(ts_code: str, start_date=None, end_date=None, limit: int = 10, **kwargs) -> pd.DataFrame:
    raw = _fin_fetch(FIN_REPORTS["dividend"], ts_code, limit)
    if raw.empty:
        return pd.DataFrame()
    out = raw.copy()
    out.insert(0, "ts_code", ts_code)
    out["source"] = "eastmoney"
    return out


for _ep in ("income", "balancesheet", "cashflow", "fina_indicator", "dividend"):
    FETCHERS[_ep] = globals()[f"fetch_{_ep}"]



def _board_fetch(report: str, filt=None, limit: int = 50, sort: str = "TRADE_DATE") -> pd.DataFrame:
    params = {
        "reportName": report, "columns": "ALL",
        "pageNumber": "1", "pageSize": str(max(1, min(limit, 500))),
        "sortColumns": sort, "sortTypes": "-1",
        "source": "WEB", "client": "WEB",
    }
    if filt:
        params["filter"] = filt
    url = FIN_BASE + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers=FIN_HEADERS)
    payload = json.loads(urllib.request.urlopen(req, timeout=TIMEOUT).read().decode("utf-8", "ignore"))
    return pd.DataFrame(((payload.get("result") or {}).get("data")) or [])


def fetch_top_list(trade_date=None, ts_code=None, limit: int = 50, **kwargs) -> pd.DataFrame:
    """龙虎榜明细（Tushare top_list 等价）。"""
    filt = None
    if trade_date:
        day = str(trade_date)
        filt = f'(TRADE_DATE=\'{day[:4]}-{day[4:6]}-{day[6:8]}\')' if len(day) == 8 else f'(TRADE_DATE=\'{day}\')'
    raw = _board_fetch("RPT_DAILYBILLBOARD_DETAILSNEW", filt=filt, limit=limit)
    if raw.empty:
        return pd.DataFrame()
    out = pd.DataFrame({
        "trade_date": raw.get("TRADE_DATE", pd.Series(dtype=str)).astype(str).str[:10].str.replace("-", ""),
        "ts_code": raw.get("SECUCODE"),
        "name": raw.get("SECURITY_NAME_ABBR") if "SECURITY_NAME_ABBR" in raw.columns else raw.get("SECURITY_NAME"),
        "amount": raw.get("BILLBOARD_DEAL_AMT"),
        "buy_amt": raw.get("BILLBOARD_BUY_AMT"),
        "sell_amt": raw.get("BILLBOARD_SELL_AMT"),
        "net_amt": raw.get("BILLBOARD_NET_AMT"),
        "close": raw.get("CLOSE_PRICE"),
        "pct_change": raw.get("CHANGE_RATE"),
        "reason": raw.get("EXPLANATION"),
        "source": "eastmoney",
    })
    return out.reset_index(drop=True)


def fetch_hsgt(trade_date=None, limit: int = 50, **kwargs) -> pd.DataFrame:
    """沪深港通成交数据。\n\n        口径差异：东财给的是**成交额**，Tushare hsgt 给的是**净买入额**，\n        两者不可直接替代，只能作活跃度参考。\n        """
    filt = None
    if trade_date:
        day = str(trade_date)
        filt = f'(TRADE_DATE=\'{day[:4]}-{day[4:6]}-{day[6:8]}\')' if len(day) == 8 else f'(TRADE_DATE=\'{day}\')'
    raw = _board_fetch("RPT_MUTUAL_DEAL_HISTORY", filt=filt, limit=limit)
    if raw.empty:
        return pd.DataFrame()
    out = pd.DataFrame({
        "trade_date": raw.get("TRADE_DATE", pd.Series(dtype=str)).astype(str).str[:10].str.replace("-", ""),
        "mutual_type": raw.get("MUTUAL_TYPE"),
        # 注意：东财这张表给的是成交额（DEAL_AMT），不是 Tushare 的净买入额
        "deal_amt": raw.get("DEAL_AMT"),
        "lead_stock": raw.get("LEAD_STOCKS_NAME"),
        "lead_pct": raw.get("LS_CHANGE_RATE"),
        "index_close": raw.get("INDEX_CLOSE_PRICE"),
        "index_pct": raw.get("INDEX_CHANGE_RATE"),
        "quota_text": raw.get("QUOTA_BALANCE_TEXT"),
        "source": "eastmoney",
    })
    return out.reset_index(drop=True)


FETCHERS["top_list"] = fetch_top_list
FETCHERS["hsgt"] = fetch_hsgt


# ── 基金（Tushare fund_basic / fund_nav 当前账号无权限）────────────
FUND_LSJZ = "https://api.fund.eastmoney.com/f10/lsjz"


def fetch_fund_basic(market: str = "etf", limit: int = 500, **kwargs) -> pd.DataFrame:
    """场内基金/ETF 列表（等价 Tushare fund_basic 的场内部分）。"""
    fs = {"etf": "b:MK0021", "lof": "b:MK0023"}.get(str(market).lower(), "b:MK0021")
    url = "https://push2.eastmoney.com/api/qt/clist/get?" + urllib.parse.urlencode({
        "pn": "1", "pz": str(max(1, min(limit, 2000))), "po": "1", "np": "1",
        "fltt": "2", "invt": "2", "fid": "f3", "fs": fs,
        "fields": "f1,f2,f3,f12,f14,f20",
    })
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0",
                                               "Referer": "https://quote.eastmoney.com/"})
    payload = json.loads(urllib.request.urlopen(req, timeout=TIMEOUT).read().decode("utf-8", "ignore"))
    diff = ((payload.get("data") or {}).get("diff")) or []
    rows = []
    for r in diff:
        code = str(r.get("f12") or "").strip()
        if len(code) != 6:
            continue
        suffix = "SH" if code.startswith(("5", "51", "56", "58")) else "SZ"
        rows.append({
            "ts_code": f"{code}.{suffix}",
            "name": r.get("f14"),
            "price": r.get("f2"),
            "pct_chg": r.get("f3"),
            "total_mv": r.get("f20"),
            "source": "eastmoney",
        })
    return pd.DataFrame(rows)


def fetch_fund_nav(ts_code: str, limit: int = 30, **kwargs) -> pd.DataFrame:
    """基金历史净值（等价 Tushare fund_nav 的 unit_nav / accum_nav）。"""
    code = str(ts_code).split(".")[0].zfill(6)
    url = FUND_LSJZ + "?" + urllib.parse.urlencode({
        "fundCode": code, "pageIndex": "1", "pageSize": str(max(1, min(limit, 200))),
    })
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0",
                                               "Referer": "https://fundf10.eastmoney.com/"})
    payload = json.loads(urllib.request.urlopen(req, timeout=TIMEOUT).read().decode("utf-8", "ignore"))
    items = ((payload.get("Data") or {}).get("LSJZList")) or []
    rows = []
    for it in items:
        try:
            rows.append({
                "ts_code": ts_code,
                "nav_date": str(it.get("FSRQ") or "").replace("-", ""),
                "unit_nav": float(it.get("DWJZ")) if it.get("DWJZ") else None,
                "accum_nav": float(it.get("LJJZ")) if it.get("LJJZ") else None,
                "nav_change_pct": float(it.get("JZZZL")) if it.get("JZZZL") not in (None, "") else None,
                "source": "eastmoney",
            })
        except (TypeError, ValueError):
            continue
    return pd.DataFrame(rows).sort_values("nav_date").reset_index(drop=True) if rows else pd.DataFrame()


FETCHERS["fund_basic"] = fetch_fund_basic
FETCHERS["fund_nav"] = fetch_fund_nav
