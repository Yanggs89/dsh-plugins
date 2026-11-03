# -*- coding: utf-8 -*-
"""回测接入层：把三个研究技能的产物，转成引擎能吃的东西。

三个技能产物形态不同，接入方式也不同（这一点必须区别对待，不能硬套）：

  factor-research      产出「因子值面板」(date × ts_code)
        → 能完整回测：每日按因子值取 topN 等权，periodic_rebalance 降频

  strategy-research    产出「信号序列」(date × ts_code 的 0/1/仓位)
        → 能完整回测：信号直接当目标权重

  selection-strategies 产出「某一天的选股清单」({stocks:[{ts_code,...}]})
        → **不能**做完整回测（历史每一天的清单需要重跑一遍筛选，代价高）
        → 改用「前向收益评估」：清单建仓后 5/10/20/60 日的收益与胜率

统一入口 run_for_skill(skill, payload, prices)。
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence

import numpy as np
import pandas as pd

from kk_common.backtest import (
    BacktestConfig,
    equal_weight_from_signals,
    periodic_rebalance,
    run_weight_backtest,
)


def _normalize_code(code: str) -> str:
    """统一成 6 位代码，便于与价格面板列名对齐。"""
    text = str(code).strip().upper()
    if "." in text:
        text = text.split(".")[0]
    return text.zfill(6) if text.isdigit() and len(text) < 6 else text


def align_panel_codes(prices: pd.DataFrame) -> pd.DataFrame:
    """把价格面板列名统一成 6 位代码（600519.SH → 600519）。"""
    mapping = {col: _normalize_code(col) for col in prices.columns}
    out = prices.rename(columns=mapping)
    return out.loc[:, ~out.columns.duplicated()]


# ── 1. factor-research：因子值面板 → 权重 ────────────────────
def weights_from_factor(
    factor: pd.DataFrame,
    top_n: int = 10,
    rebalance_days: int = 20,
    min_names: int = 5,
    ascending: bool = False,
) -> pd.DataFrame:
    """因子值面板 → 目标权重表。

    factor: index=日期, columns=标的(6位代码), 值=因子值
    ascending: True 表示因子值越小越好（如估值类）
    """
    cleaned = factor.replace([np.inf, -np.inf], np.nan)
    raw = pd.DataFrame(0.0, index=cleaned.index, columns=cleaned.columns)
    for date, row in cleaned.iterrows():
        valid = row.dropna()
        if len(valid) < min_names:
            continue
        ordered = valid.sort_values(ascending=ascending)
        picked = ordered.head(min(top_n, len(ordered))).index
        raw.loc[date, picked] = 1.0 / len(picked)
    return periodic_rebalance(raw, every=rebalance_days)


def backtest_factor(
    prices: pd.DataFrame,
    factor: pd.DataFrame,
    top_n: int = 10,
    rebalance_days: int = 20,
    min_names: Optional[int] = None,
    config: Optional[BacktestConfig] = None,
) -> Dict[str, Any]:
    panel = align_panel_codes(prices)
    # 因子表必须与价格面板同样规范化列名，否则 7 位代码（113050.SH）对不上 6 位列，
    # reindex 后全 NaN → fillna(0) → 静默空仓（这个 bug 会伪装成「策略没信号」）
    factor = align_panel_codes(factor)
    if min_names is None:
        min_names = max(1, min(5, len(panel.columns)))
    weights = weights_from_factor(factor, top_n=top_n, rebalance_days=rebalance_days, min_names=min_names)
    weights = weights.reindex(index=panel.index, columns=panel.columns).fillna(0.0)
    result = run_weight_backtest(panel, weights, config)
    result["adapter"] = {
        "skill": "factor-research",
        "top_n": top_n,
        "rebalance_days": rebalance_days,
        "min_names": min_names,
    }
    return result


# ── 2. strategy-research：信号序列 → 权重 ────────────────────
def weights_from_signal(
    signals: pd.DataFrame,
    rebalance_days: int = 1,
    is_weight: bool = False,
) -> pd.DataFrame:
    """信号序列 → 目标权重表。

    signals: index=日期, columns=标的, 值=信号（is_weight=False 时按 >0 视为持有）
    is_weight: True 表示输入已是权重（0~1）
    """
    if is_weight:
        weights = signals.clip(lower=0.0, upper=1.0).fillna(0.0)
    else:
        weights = equal_weight_from_signals(signals.fillna(0.0), top_n=max(1, int((signals > 0).sum(axis=1).max() or 1)))
    return periodic_rebalance(weights, every=rebalance_days)


def backtest_signal(
    prices: pd.DataFrame,
    signals: pd.DataFrame,
    rebalance_days: int = 1,
    is_weight: bool = False,
    config: Optional[BacktestConfig] = None,
) -> Dict[str, Any]:
    panel = align_panel_codes(prices)
    signals = align_panel_codes(signals)
    weights = weights_from_signal(signals, rebalance_days=rebalance_days, is_weight=is_weight)
    weights = weights.reindex(index=panel.index, columns=panel.columns).fillna(0.0)
    result = run_weight_backtest(panel, weights, config)
    result["adapter"] = {"skill": "strategy-research", "rebalance_days": rebalance_days, "is_weight": is_weight}
    return result


# ── 3. selection-strategies：单日清单 → 前向收益评估 ─────────
def forward_return_report(
    prices: pd.DataFrame,
    picks: Sequence[str],
    base_date: Any,
    horizons: Sequence[int] = (5, 10, 20, 60),
    bench: Optional[pd.Series] = None,
) -> Dict[str, Any]:
    """选股清单建仓后的前向收益（等权），这是「单日清单」唯一诚实的验证方式。"""
    panel = align_panel_codes(prices)
    if bench is not None:
        bench = bench.copy()
        bench.index = pd.to_datetime(bench.index)
    index = panel.index
    # 面板 index 可能是 Timestamp（Tushare）或 'YYYYMMDD' 字符串（新浪/腾讯），
    # 直接混比会抛 TypeError，这里统一成 YYYYMMDD 字符串再比（该格式下字典序 = 时间序）
    def _day_key(value) -> str:
        return str(value).replace("-", "").replace("/", "")[:8]

    base_key = _day_key(base_date)
    keys = [_day_key(i) for i in index]
    pos = next((i for i, k in enumerate(keys) if k >= base_key), -1)
    if pos < 0:
        raise ValueError(f"基准日 {base_date} 之后没有交易数据（面板区间 {keys[0]} ~ {keys[-1]}）")

    codes = [_normalize_code(c) for c in picks]
    codes = [c for c in codes if c in panel.columns]
    out: Dict[str, Any] = {
        "skill": "selection-strategies",
        "base_date": _day_key(index[pos]),
        "picks": len(picks),
        "matched": len(codes),
        "horizons": [],
    }
    for horizon in horizons:
        end = pos + int(horizon)
        if end >= len(index):
            out["horizons"].append({"horizon": horizon, "available": False})
            continue
        start_prices = panel.iloc[pos]
        end_prices = panel.iloc[end]
        rets = (end_prices / start_prices - 1.0).dropna()
        picked = rets[[c for c in codes if c in rets.index]]
        if len(picked) == 0:
            out["horizons"].append({"horizon": horizon, "available": False})
            continue
        entry = {
            "horizon": horizon,
            "available": True,
            "end_date": _day_key(index[end]),
            "equal_weight_return_pct": round(float(picked.mean()) * 100, 2),
            "win_rate_pct": round(float((picked > 0).mean()) * 100, 1),
            "best_pct": round(float(picked.max()) * 100, 2),
            "worst_pct": round(float(picked.min()) * 100, 2),
            "median_pct": round(float(picked.median()) * 100, 2),
        }
        if bench is not None:
            aligned = bench.reindex(index)
            if not pd.isna(aligned.iloc[pos]) and not pd.isna(aligned.iloc[end]):
                bench_ret = float(aligned.iloc[end] / aligned.iloc[pos] - 1.0)
                entry["bench_return_pct"] = round(bench_ret * 100, 2)
                entry["excess_pct"] = round((float(picked.mean()) - bench_ret) * 100, 2)
        out["horizons"].append(entry)
    return out


# ── 统一入口 ────────────────────────────────────────────────
SKILLS = {
    # 通用分派：任何技能只要提供下面三种 payload 之一就能回测
    "factor-research": "完整回测（因子值 → 权重）",
    "strategy-research": "完整回测（信号 → 权重）",
    "selection-strategies": "前向收益评估（单日清单）",
    # 品种专项（数据源已打通）：可转债/ETF/期货/期指期权/个股/行业
    "cb-analysis": "可转债（双低因子回测 / 清单前向收益）",
    "etf-analysis": "ETF（因子回测 / 清单前向收益）",
    "futures-analysis": "股指期货（信号回测 / 清单前向收益）",
    "option-futures-linkage": "期指期权联动（信号回测）",
    "options-volatility": "期权波动率（因子回测）",
    "stock-analysis": "个股（因子回测 / 缠论信号回测）",
    "industry-analysis": "行业（因子回测）",
    "market-linkage-engine": "市场联动（综合评分信号回测）",
    "valuation-model": "估值（因子回测：PE/PB 分位）",
    "a-stock-screener": "选股器（清单前向收益）",
}


def run_for_skill(skill: str, payload: Dict[str, Any], prices: pd.DataFrame,
                  config: Optional[BacktestConfig] = None) -> Dict[str, Any]:
    """按 payload 形态分派，而不是按技能名硬编码。

    优先级：factor（完整回测） > signals（信号回测） > picks（前向收益）。
    这样新增技能只要产出其中一种 payload 就能直接回测，无需改这里。
    """
    if skill not in SKILLS:
        raise ValueError(f"未注册的技能：{skill}（已注册：{', '.join(SKILLS)}）")
    if "factor" in payload and payload["factor"] is not None:
        return backtest_factor(prices, payload["factor"], top_n=payload.get("top_n", 10),
                               rebalance_days=payload.get("rebalance_days", 20), config=config)
    if "signals" in payload and payload["signals"] is not None:
        return backtest_signal(prices, payload["signals"], rebalance_days=payload.get("rebalance_days", 1),
                               is_weight=payload.get("is_weight", False), config=config)
    if "picks" in payload and payload["picks"] is not None:
        if "base_date" not in payload:
            raise ValueError(f"{skill}：picks 模式必须同时给 base_date")
        return forward_return_report(prices, payload["picks"], payload["base_date"],
                                     horizons=payload.get("horizons", (5, 10, 20, 60)),
                                     bench=payload.get("bench"))
    raise ValueError(
        f"{skill}：payload 至少要提供 factor / signals / picks 之一，当前只有 {sorted(payload)} "
    )




def assert_backtest_sane(result: Dict[str, Any], skill: str = "", min_days: int = 5) -> Dict[str, Any]:
    """回测结果出口断言：防止「跑完但全仓 0 / 净值不动」的假通过。

    检查：有 equity、净值点数够、净值有波动、仓位非全 0。
    不满足直接抛错，而不是让调用方拿着 0% 收益当结论。
    """
    equity = result.get("equity")
    nav = exp = None
    if hasattr(equity, "columns") and "nav" in getattr(equity, "columns", []):
        nav, exp = equity["nav"], equity.get("exposure")
    elif isinstance(equity, dict):
        nav, exp = equity.get("nav"), equity.get("exposure")

    label = f"{skill} 回测" if skill else "回测"
    if nav is None or len(nav) == 0:
        raise ValueError(f"{label}结果缺少 equity/净值序列")
    if len(nav) < min_days:
        raise ValueError(f"{label}净值只有 {len(nav)} 个点（< {min_days}），样本不足")

    first, last = float(nav.iloc[0]), float(nav.iloc[-1])
    if abs(last - first) < 1e-9 and float(nav.max()) == float(nav.min()):
        raise ValueError(
            f"{label}净值全程无变化（{first:.2f} → {last:.2f}）——通常意味着从未建仓，请检查因子/信号与价格面板的列名和日期是否对齐"
        )
    if exp is not None and len(exp):
        avg = float(exp.mean())
        if avg <= 1e-9:
            raise ValueError(
                f"{label}平均仓位为 0——从未建仓。常见原因：因子表列名（如 113050.SH）与价格面板列名（113050）不一致"
            )
    return result


def describe_adapters() -> Dict[str, str]:
    return dict(SKILLS)
