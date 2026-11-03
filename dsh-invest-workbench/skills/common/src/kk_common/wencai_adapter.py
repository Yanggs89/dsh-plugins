# -*- coding: utf-8 -*-
"""问财适配器：把自然语言查询的宽表结果，归一成与 Tushare 一致的长表。

问财返回的是「一行一个标的、日期横向铺开」的宽表：
    {"指数代码": "000300.SH", "收盘价[20261102]": "4016.92", "收盘价[20261030]": 3985.5, ...}
本模块负责转成：
    trade_date | close | ts_code | source

新增一个「逻辑接口」的降级实现时，只需要在这里加一个 fetch_xxx 函数，
并在 kk_common.fallback 里注册 —— 这是「新增数据源只改一处」的落点。
"""
from __future__ import annotations

import re
from typing import Optional

import pandas as pd

from kk_common.iwencai_client import IwencaiClient

# 常见指数：代码 → 问财里认的名字
INDEX_NAMES = {
    "000300.SH": "沪深300",
    "000001.SH": "上证指数",
    "399001.SZ": "深证成指",
    "399006.SZ": "创业板指",
    "000016.SH": "上证50",
    "000905.SH": "中证500",
    "000852.SH": "中证1000",
    "000688.SH": "科创50",
}

_DATE_KEY = re.compile(r"\[(\d{8})\]")


def _cn_date(yyyymmdd: str) -> str:
    """20261020 → 2026年10月20日"""
    return f"{yyyymmdd[:4]}年{yyyymmdd[4:6]}月{yyyymmdd[6:]}日"


def _to_float(value) -> Optional[float]:
    try:
        text = str(value).replace(",", "").strip()
        if text in ("", "-", "--", "None", "nan"):
            return None
        return float(text)
    except Exception:
        return None


def parse_wide_index_row(row: dict) -> list:
    """把一行宽表解析成 [(trade_date, close), ...]，按日期升序。"""
    out = []
    for key, value in row.items():
        match = _DATE_KEY.search(str(key))
        if not match:
            continue
        if not any(token in str(key) for token in ("收盘价", "收盘")):
            continue
        close = _to_float(value)
        if close is not None:
            out.append((match.group(1), close))
    out.sort(key=lambda item: item[0])
    return out


def fetch_daily(
    ts_code: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    client: Optional[IwencaiClient] = None,
) -> pd.DataFrame:
    """问财取个股日线收盘序列，返回 DataFrame[trade_date, close, ts_code, source]。

    与 Tushare daily 的 close 口径一致（问财返回前复权收盘）。
    """
    if not ts_code:
        raise ValueError("问财个股日线需要 ts_code")
    if not start_date or not end_date:
        raise ValueError("问财个股日线需要 start_date 与 end_date（YYYYMMDD）")
    code6 = str(ts_code).split(".")[0]
    question = f"{code6}从{_cn_date(start_date)}到{_cn_date(end_date)}的每日收盘价"
    cli = client or IwencaiClient()
    resp = cli.query(question, limit="1")
    rows = resp.get("datas") if isinstance(resp, dict) else None
    if not isinstance(rows, list):
        return pd.DataFrame(columns=["trade_date", "close", "ts_code", "source"])
    records = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        code = str(row.get("股票代码") or ts_code)
        for trade_date, close in parse_wide_index_row(row):
            records.append({"trade_date": trade_date, "close": close, "ts_code": code, "source": "wencai"})
    if not records:
        return pd.DataFrame(columns=["trade_date", "close", "ts_code", "source"])
    df = pd.DataFrame(records).drop_duplicates(subset=["trade_date"]).sort_values("trade_date")
    if start_date:
        df = df[df["trade_date"] >= start_date]
    if end_date:
        df = df[df["trade_date"] <= end_date]
    return df.reset_index(drop=True)


def fetch_index_daily(
    ts_code: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    client: Optional[IwencaiClient] = None,
) -> pd.DataFrame:
    """问财取指数日线收盘序列，返回 DataFrame[trade_date, close, ts_code, source]。"""
    name = INDEX_NAMES.get(ts_code)
    if name is None:
        raise ValueError(f"问财适配器未登记该指数：{ts_code}（在 INDEX_NAMES 里补名字即可）")
    if not start_date or not end_date:
        raise ValueError("问财指数日线需要 start_date 与 end_date（YYYYMMDD）")
    question = f"{name}指数从{_cn_date(start_date)}到{_cn_date(end_date)}的每日收盘价"
    cli = client or IwencaiClient()
    resp = cli.query(question, limit="1")
    rows = resp.get("datas") if isinstance(resp, dict) else None
    if not isinstance(rows, list):
        return pd.DataFrame(columns=["trade_date", "close", "ts_code", "source"])
    records = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        code = str(row.get("指数代码") or ts_code)
        for trade_date, close in parse_wide_index_row(row):
            records.append(
                {"trade_date": trade_date, "close": close, "ts_code": code, "source": "wencai"}
            )
    if not records:
        return pd.DataFrame(columns=["trade_date", "close", "ts_code", "source"])
    df = pd.DataFrame(records).drop_duplicates(subset=["trade_date"]).sort_values("trade_date")
    if start_date:
        df = df[df["trade_date"] >= start_date]
    if end_date:
        df = df[df["trade_date"] <= end_date]
    return df.reset_index(drop=True)


# ── 以下为实测可等价替代的扩展接口 ──────────────────────────────


def _parse_keyed_series(row: dict, key_word: str) -> list:
    """从宽表行里按关键词提取 [(日期, 数值)]，键形如 '周收盘价[20261103]'。"""
    out = []
    for key, value in row.items():
        text = str(key)
        if key_word not in text:
            continue
        match = _DATE_KEY.search(text)
        if not match:
            continue
        number = _to_float(value)
        if number is not None:
            out.append((match.group(1), number))
    out.sort(key=lambda item: item[0])
    return out


def _series_frame(records: list, code: str, column: str) -> pd.DataFrame:
    if not records:
        return pd.DataFrame(columns=["trade_date", column, "ts_code", "source"])
    # records 是 [(trade_date, value), ...] 元组列表，必须先转成带列名的字典
    df = pd.DataFrame([{"trade_date": d, column: v} for d, v in records])
    df = df.drop_duplicates(subset=["trade_date"]).sort_values("trade_date")
    df["ts_code"] = code
    df["source"] = "wencai"
    return df[["trade_date", column, "ts_code", "source"]].reset_index(drop=True)


def fetch_fund_daily(ts_code: str, start_date=None, end_date=None, client=None) -> pd.DataFrame:
    """ETF/基金日线收盘（问财：基金代码 + 收盘价[日期]）。"""
    code6 = str(ts_code).split(".")[0]
    question = f"{code6}从{_cn_date(start_date)}到{_cn_date(end_date)}的每日收盘价"
    resp = (client or IwencaiClient()).query(question, limit="1")
    rows = resp.get("datas") if isinstance(resp, dict) else None
    records = []
    for row in rows or []:
        if isinstance(row, dict):
            records.extend(_parse_keyed_series(row, "收盘价"))
    return _series_frame(records, code6, "close")


def fetch_weekly(ts_code: str, start_date=None, end_date=None, client=None) -> pd.DataFrame:
    """个股周线收盘。"""
    code6 = str(ts_code).split(".")[0]
    question = f"{code6}从{_cn_date(start_date)}到{_cn_date(end_date)}的每周收盘价"
    resp = (client or IwencaiClient()).query(question, limit="1")
    rows = resp.get("datas") if isinstance(resp, dict) else None
    records = []
    for row in rows or []:
        if isinstance(row, dict):
            records.extend(_parse_keyed_series(row, "周收盘价"))
    return _series_frame(records, code6, "close")


def fetch_monthly(ts_code: str, start_date=None, end_date=None, client=None) -> pd.DataFrame:
    """个股月线收盘。"""
    code6 = str(ts_code).split(".")[0]
    question = f"{code6}从{_cn_date(start_date)}到{_cn_date(end_date)}的每月收盘价"
    resp = (client or IwencaiClient()).query(question, limit="1")
    rows = resp.get("datas") if isinstance(resp, dict) else None
    records = []
    for row in rows or []:
        if isinstance(row, dict):
            records.extend(_parse_keyed_series(row, "月收盘价"))
    return _series_frame(records, code6, "close")


MONEYFLOW_MAX_DAYS = 30


def fetch_moneyflow(ts_code: str, start_date=None, end_date=None, client=None) -> pd.DataFrame:
    """主力资金流向，单位**万元**（与 Tushare moneyflow 的 net_mf_amount 对齐）。

    口径提示：同花顺"主力资金流向"与东财"主力净流入"、Tushare 大单+超大单的
    定义不同，同一日数值可能相差数倍，跨源比较前必须确认口径，不可直接相减。

    注意：问财对区间查询返回的是**区间累计值**（键形如 主力资金流向[20261102-20261103]），
    不是逐日序列，无法拆分。因此这里逐日查询；区间超过 MONEYFLOW_MAX_DAYS 天直接报错，
    避免把问财额度打爆（单日 1 次调用）。
    """
    from datetime import datetime, timedelta

    cli = client or IwencaiClient()
    code6 = str(ts_code).split(".")[0]
    sd = start_date or end_date
    ed = end_date or start_date
    if not sd or not ed:
        raise ValueError("问财资金流需要 start_date 与 end_date（YYYYMMDD）")

    d0 = datetime.strptime(str(sd), "%Y%m%d")
    d1 = datetime.strptime(str(ed), "%Y%m%d")
    if d1 < d0:
        d0, d1 = d1, d0
    span = (d1 - d0).days + 1
    if span > MONEYFLOW_MAX_DAYS:
        raise ValueError(
            f"问财资金流逐日查询上限 {MONEYFLOW_MAX_DAYS} 天，本次跨度 {span} 天；"
            "请缩小区间或改用 Tushare moneyflow"
        )

    records = []
    cursor = d0
    while cursor <= d1:
        day = cursor.strftime("%Y%m%d")
        try:
            resp = cli.query(f"{code6}在{_cn_date(day)}的主力资金流向", limit="1")
            rows = resp.get("datas") if isinstance(resp, dict) else None
            for row in rows or []:
                if not isinstance(row, dict):
                    continue
                for key, value in row.items():
                    text = str(key)
                    if "主力资金流向" not in text or day not in text:
                        continue
                    number = _to_float(value)
                    if number is not None:
                        records.append((day, number))
        except Exception:
            pass
        cursor += timedelta(days=1)
    # 单位统一：问财返回元，Tushare/东财适配器均为万元
    records = [(day, round(float(n) / 10000.0, 2)) for day, n in records]
    return _series_frame(records, code6, "net_mf_amount")


# 接口名 → 处理函数（fallback 按此分派）
EXTRA_FETCHERS = {
    "fund_daily": fetch_fund_daily,
    "weekly": fetch_weekly,
    "monthly": fetch_monthly,
    "moneyflow": fetch_moneyflow,
}

# 无法用问财等价替代的接口，附原因（供 coverage 与文档说明，不参与运行时）
NO_WENCAI_FALLBACK = {
    "fut_daily": "问财不认期货合约代码，返回空",
    "fut_basic": "问财给不出期货合约全表",
    "fut_holding": "问财给不出会员持仓明细",
    "fut_mapping": "问财给不出合约映射表",
    "fut_wm": "问财给不出期货仓单",
    "opt_daily": "问财不认期权合约代码",
    "opt_basic": "问财给不出期权合约全表",
    "income": "问财只有营收/归母净利等少数科目，与 Tushare 数十字段不等价",
    "balancesheet": "财务科目字段残缺，硬转会失真",
    "cashflow": "财务科目字段残缺，硬转会失真",
    "fina_indicator": "财务指标口径与 Tushare 不一致",
    "fina_mainbz": "主营构成口径不一致",
    "dividend": "分红明细无法按区间回溯",
    "sw_daily": "问财行业指数只返回代码与简称，无行情数据",
    "index_member": "成分股名单无法按历史时点回溯",
    "index_weight": "权重数据无法按历史时点回溯",
    "top_list": "龙虎榜只能查当日，无法按任意区间回溯",
    "top_inst": "机构成交明细同上",
    "limit_list": "涨停板数据口径不同",
    "limit_list_d": "同上",
    "cyq_chips": "筹码分布问财无对应字段",
    "stk_holdernumber": "股东户数口径不同",
    "stk_holdertrade": "增减持明细无法回溯",
    "top10_holders": "十大股东无法按历史时点回溯",
    "top10_floatholders": "同上",
    "moneyflow_dc": "东财口径字段问财无对应",
    "moneyflow_hsgt": "陆股通口径不同",
    "moneyflow_ind_ths": "行业口径不同",
    "hsgt": "陆股通汇总问财无对应",
    "hsgt_top10": "陆股通十大成交无法回溯",
    "margin": "两融汇总口径不同",
    "margin_detail": "两融明细无法回溯",
    "shibor": "Shibor 问财无数据",
    "shibor_lpr": "LPR 问财无数据",
    "fund_basic": "基金全表问财给不出",
    "fund_nav": "净值口径不同",
    "fund_share": "份额数据问财无对应",
    "fund_div": "基金分红明细问财无对应",
    "fund_portfolio": "持仓明细问财无对应",
    "fund_manager": "基金经理问财无结构化字段",
    "stk_mins": "分钟线问财不提供",
    "pro_bar": "复权因子问答财无对应",
}
