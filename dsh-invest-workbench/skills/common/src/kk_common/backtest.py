# -*- coding: utf-8 -*-
"""统一回测引擎（向量化）。

设计原则
--------
1. 策略只产出「目标权重表」（index=交易日, columns=标的, 值=权重），
   回测、成本、指标、防前视全部由引擎负责 —— 新策略接入不改引擎。
2. 防前视：t 日收盘算出的权重，t+1 才生效（weights.shift(1)）。
3. 成本：佣金 + 滑点按换手额计；不做融资、不做做空。
4. 输出结构化结果，可直接喂给看板渲染器。

典型用法
--------
    prices  = load_close_panel(["600519.SH", "000300.SH"], "20250101", "20261102")
    weights = my_strategy(prices)            # DataFrame，同 prices 的 index/columns
    result  = run_weight_backtest(prices, weights)
    print(result["metrics"])
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

TRADING_DAYS = 252


@dataclass
class BacktestConfig:
    capital: float = 1_000_000.0
    commission: float = 0.00025      # 佣金（双边各一次）
    slippage: float = 0.001          # 滑点
    stamp_duty: float = 0.0          # 印花税（A股卖出千分之一，ETF 免）
    risk_free: float = 0.02          # 无风险利率（年化），用于夏普
    max_weight_per_asset: float = 1.0
    notes: str = ""

    def cost_rate(self) -> float:
        return self.commission + self.slippage


def _clean_panel(prices: pd.DataFrame) -> pd.DataFrame:
    panel = prices.copy()
    panel = panel.sort_index()
    panel = panel.apply(pd.to_numeric, errors="coerce")
    return panel.ffill()


def _max_drawdown(nav: pd.Series) -> float:
    peak = nav.cummax()
    dd = nav / peak - 1.0
    return float(dd.min()) if len(dd) else 0.0


def _drawdown_series(nav: pd.Series) -> pd.Series:
    return nav / nav.cummax() - 1.0


def compute_metrics(nav: pd.Series, turnovers: Optional[pd.Series] = None,
                    config: Optional[BacktestConfig] = None) -> Dict[str, Any]:
    """净值序列 → 风险收益指标。"""
    cfg = config or BacktestConfig()
    nav = nav.dropna()
    if len(nav) < 2:
        return {"bars": len(nav), "error": "样本不足"}
    rets = nav.pct_change().dropna()
    years = len(nav) / TRADING_DAYS
    total = float(nav.iloc[-1] / nav.iloc[0] - 1.0)
    cagr = (nav.iloc[-1] / nav.iloc[0]) ** (1.0 / years) - 1.0 if years > 0 else 0.0
    vol = float(rets.std() * math.sqrt(TRADING_DAYS)) if len(rets) > 1 else 0.0
    mdd = _max_drawdown(nav)
    sharpe = ((cagr - cfg.risk_free) / vol) if vol > 0 else None
    downside = rets[rets < 0]
    sortino = (cagr - cfg.risk_free) / float(downside.std() * math.sqrt(TRADING_DAYS)) if len(downside) > 1 and downside.std() > 0 else None
    return {
        "bars": int(len(nav)),
        "start": str(nav.index[0]),
        "end": str(nav.index[-1]),
        "total_return_pct": round(total * 100, 2),
        "cagr_pct": round(cagr * 100, 2),
        "annual_vol_pct": round(vol * 100, 2),
        "max_drawdown_pct": round(mdd * 100, 2),
        "calmar": round(cagr / abs(mdd), 2) if mdd < 0 else None,
        "sharpe": round(sharpe, 2) if sharpe is not None else None,
        "sortino": round(sortino, 2) if sortino is not None else None,
        "win_rate_daily_pct": round(float((rets > 0).mean()) * 100, 2) if len(rets) else None,
        "best_day_pct": round(float(rets.max()) * 100, 2) if len(rets) else None,
        "worst_day_pct": round(float(rets.min()) * 100, 2) if len(rets) else None,
        "avg_turnover_pct": round(float(turnovers.mean()) * 100, 2) if turnovers is not None and len(turnovers) else None,
    }


def run_weight_backtest(
    prices: pd.DataFrame,
    weights: pd.DataFrame,
    config: Optional[BacktestConfig] = None,
) -> Dict[str, Any]:
    """按目标权重表回测。

    prices:  index=交易日, columns=标的, 值=收盘价
    weights: 同形状，值为目标权重（合计 ≤ 1，剩余视为现金）
    返回 dict：nav / drawdown / metrics / turnover / positions
    """
    cfg = config or BacktestConfig()
    panel = _clean_panel(prices)
    if panel.empty:
        raise ValueError("价格面板为空")

    w = weights.reindex(index=panel.index, columns=panel.columns).fillna(0.0)
    if (w < 0).any().any():
        raise ValueError("不支持做空：权重出现负值")
    row_sum = w.sum(axis=1)
    if (row_sum > 1.0001).any():
        raise ValueError("单日权重合计超过 1：%s" % row_sum[row_sum > 1.0001].head().to_dict())

    rets = panel.pct_change().fillna(0.0)
    # 防前视：t 日定的权重，t+1 才吃到收益
    effective = w.shift(1).fillna(0.0)
    gross = (effective * rets).sum(axis=1)
    turnover = (effective - effective.shift(1).fillna(0.0)).abs().sum(axis=1)
    cost = turnover * cfg.cost_rate()
    net = gross - cost
    nav = (1.0 + net).cumprod() * cfg.capital

    equity = pd.DataFrame({
        "nav": nav,
        "gross_return": gross,
        "cost": cost,
        "turnover": turnover,
        "exposure": effective.sum(axis=1),
    })
    metrics = compute_metrics(nav / cfg.capital, turnover, cfg)
    metrics["capital"] = cfg.capital
    metrics["final_nav"] = round(float(nav.iloc[-1]), 2)
    metrics["avg_exposure_pct"] = round(float(effective.sum(axis=1).mean()) * 100, 2)
    metrics["rebalance_count"] = int((turnover > 1e-9).sum())

    return {
        "nav": nav,
        "drawdown": _drawdown_series(nav),
        "equity": equity,
        "metrics": metrics,
        "positions": effective,
        "config": {
            "commission": cfg.commission,
            "slippage": cfg.slippage,
            "cost_rate": cfg.cost_rate(),
            "execution": "t日收盘定权重，t+1生效（无前视）",
            "risk_free": cfg.risk_free,
        },
    }


def equal_weight_from_signals(signals: pd.DataFrame, top_n: int = 2) -> pd.DataFrame:
    """信号表 → 等权权重表。

    signals: index=日期, columns=标的, 值=分数（越大越优先；NaN/0 视为不选）
    top_n:   每期选前 N 个，等权
    """
    out = pd.DataFrame(0.0, index=signals.index, columns=signals.columns)
    for date, row in signals.iterrows():
        valid = row.dropna()
        valid = valid[valid > 0]
        if len(valid) == 0:
            continue
        picked = valid.nlargest(min(top_n, len(valid))).index
        out.loc[date, picked] = 1.0 / len(picked)
    return out


def periodic_rebalance(weights: pd.DataFrame, every: int = 10) -> pd.DataFrame:
    """把逐日权重降频为每 N 根 K 线调一次（其余日沿用上次）。"""
    if every <= 1:
        return weights
    out = weights.copy()
    hold = pd.Series(0.0, index=weights.columns)
    for i, date in enumerate(weights.index):
        if i % every == 0:
            hold = weights.loc[date]
        out.loc[date] = hold
    return out


def to_curve_payload(nav: pd.Series, bench: Optional[pd.Series] = None) -> Dict[str, Any]:
    """转成看板可直接消费的时间序列结构。"""
    def norm(series):
        series = series.dropna()
        if len(series) == 0:
            return []
        base = float(series.iloc[0])
        return [round(float(v) / base, 4) for v in series]

    labels = [str(d) for d in nav.dropna().index]
    series = [{"name": "策略净值", "color": "#31c7a2", "values": norm(nav)}]
    if bench is not None:
        aligned = bench.reindex(nav.index)
        series.append({"name": "基准", "color": "#7aa2f7", "values": norm(aligned)})
    return {"labels": labels, "series": series}
