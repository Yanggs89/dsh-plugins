# -*- coding: utf-8 -*-
"""调用遥测：统计、限流、调用方识别。

设计目标（对应四项改进的 1/3）：
  1) 每次外部数据调用记一条 JSONL：时间、数据源、接口、耗时、成功与否、调用方技能
  2) 按数据源做令牌桶限流（每分钟上限）+ 并发上限，避免多技能并发互相挤压
  3) 调用方技能名从调用栈路径里自动识别（skills/<name>/...），技能脚本零改造
  4) 线程/进程安全：单进程用锁，多进程靠 JSONL 追加写（每行一次 write）

数据落在 <数据根>/telemetry/calls-YYYYMMDD.jsonl，不写库、不依赖 DSH。
"""
from __future__ import annotations

import json
import os
import threading
import time
import traceback
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def _today() -> str:
    return datetime.now().strftime("%Y%m%d")


def resolve_home() -> str:
    home = os.environ.get("DSH_HOME") or os.environ.get("QILIN_HOME")
    if home and home.strip():
        return home.strip()
    return os.path.join(os.path.expanduser("~"), ".dsh")


def default_root() -> str:
    # 遥测数据根：优先当前工作区（bash 子进程沙箱只允许写工作区），
    # 其次系统临时盘。设 KK_TELEMETRY_DIR 可覆盖。
    custom = os.environ.get("KK_TELEMETRY_DIR")
    if custom and custom.strip():
        return custom.strip()
    cwd = os.getcwd()
    if cwd and os.access(cwd, os.W_OK):
        return os.path.join(cwd, ".wb-telemetry")
    import tempfile

    return os.path.join(tempfile.gettempdir(), "wb-telemetry")


@dataclass
class SourceLimit:
    """单个数据源的限流参数。"""

    per_minute: int = 0          # 0 = 不限
    max_concurrent: int = 0      # 0 = 不限
    min_interval_ms: int = 0     # 两次调用最小间隔

    def as_dict(self) -> Dict[str, int]:
        return {
            "per_minute": self.per_minute,
            "max_concurrent": self.max_concurrent,
            "min_interval_ms": self.min_interval_ms,
        }


@dataclass
class CallRecord:
    source: str
    endpoint: str
    ok: bool
    ms: float
    skill: str
    error: str = ""
    cached: bool = False
    empty: bool = False
    extra: Dict[str, Any] = field(default_factory=dict)

    def as_dict(self) -> Dict[str, Any]:
        out = {
            "ts": _now_iso(),
            "source": self.source,
            "endpoint": self.endpoint,
            "ok": self.ok,
            "ms": round(self.ms, 1),
            "skill": self.skill,
            "cached": self.cached,
            "empty": self.empty,
        }
        if self.error:
            out["error"] = self.error[:400]
        if self.extra:
            out["extra"] = self.extra
        return out


class RateLimitedError(RuntimeError):
    """超过该数据源每分钟配额。调用方应降级或等待。"""


class Telemetry:
    """进程内单例：限流状态 + 统计写入。"""

    def __init__(self, root: Optional[str] = None, enabled: bool = True):
        self.root = root or default_root()
        self.enabled = enabled
        self._lock = threading.Lock()
        self._windows: Dict[str, deque] = {}
        self._last_call: Dict[str, float] = {}
        self._semaphores: Dict[str, threading.Semaphore] = {}
        self._limits: Dict[str, SourceLimit] = {}
        self._counters: Dict[str, Dict[str, Any]] = {}

    # ── 配置 ────────────────────────────────────────────────
    def set_limit(self, source: str, limit: SourceLimit) -> None:
        with self._lock:
            self._limits[source] = limit
            if limit.max_concurrent > 0 and source not in self._semaphores:
                self._semaphores[source] = threading.Semaphore(limit.max_concurrent)

    def limit_of(self, source: str) -> SourceLimit:
        return self._limits.get(source, SourceLimit())

    def file_path(self) -> str:
        return os.path.join(self.root, f"calls-{_today()}.jsonl")

    # ── 限流 ────────────────────────────────────────────────
    def acquire(self, source: str, wait: bool = True, timeout: float = 30.0) -> Optional[threading.Semaphore]:
        """申请一次调用许可。

        wait=False 时超限直接抛 RateLimitedError（供不想阻塞的技能降级）。
        返回需要释放的信号量（无并发限制时返回 None）。
        """
        if not self.enabled:
            return None
        limit = self.limit_of(source)
        deadline = time.monotonic() + timeout
        while True:
            with self._lock:
                now = time.monotonic()
                window = self._windows.setdefault(source, deque())
                if limit.per_minute > 0:
                    while window and now - window[0] > 60.0:
                        window.popleft()
                    if len(window) >= limit.per_minute:
                        earliest = window[0] + 60.0
                        wait_s = max(0.0, earliest - now)
                        if not wait:
                            raise RateLimitedError(
                                f"{source} 触发限流：{limit.per_minute}/分钟，请 {wait_s:.1f}s 后重试"
                            )
                        if time.monotonic() > deadline:
                            raise RateLimitedError(f"{source} 限流等待超时（{timeout}s）")
                        need_sleep = wait_s
                    else:
                        need_sleep = 0.0
                else:
                    need_sleep = 0.0
                if need_sleep <= 0.0 and limit.min_interval_ms > 0:
                    last = self._last_call.get(source)
                    if last is not None:
                        gap = (now - last) * 1000.0
                        if gap < limit.min_interval_ms:
                            need_sleep = (limit.min_interval_ms - gap) / 1000.0
                if need_sleep <= 0.0:
                    window.append(now)
                    self._last_call[source] = now
                    break
            time.sleep(min(need_sleep, 1.0))
        sem = self._semaphores.get(source)
        if sem is not None:
            if not sem.acquire(timeout=timeout):
                raise RateLimitedError(f"{source} 并发上限等待超时（{timeout}s）")
        return sem

    def release(self, sem: Optional[threading.Semaphore]) -> None:
        if sem is not None:
            try:
                sem.release()
            except ValueError:
                pass

    # ── 调用方识别 ──────────────────────────────────────────
    def caller_skill(self) -> str:
        """从调用栈路径里找 skills/<name>/，认不出就返回 unknown。"""
        ignored = {"common"}
        try:
            for frame in traceback.extract_stack():
                path = (frame.filename or "").replace("\\", "/")
                marker = "/skills/"
                idx = path.find(marker)
                if idx < 0:
                    continue
                rest = path[idx + len(marker):]
                if "/" not in rest:
                    continue
                name = rest.split("/", 1)[0]
                if name in ignored:
                    continue
                return name
        except Exception:
            pass
        return os.environ.get("KK_SKILL") or "unknown"

    # ── 记录 ────────────────────────────────────────────────
    def record(self, rec: CallRecord) -> None:
        if not self.enabled:
            return
        with self._lock:
            bucket = self._counters.setdefault(rec.source, {"ok": 0, "fail": 0, "ms_sum": 0.0})
            if rec.ok:
                bucket["ok"] += 1
            else:
                bucket["fail"] += 1
            bucket["ms_sum"] += rec.ms
        try:
            os.makedirs(self.root, exist_ok=True)
            line = json.dumps(rec.as_dict(), ensure_ascii=False)
            with open(self.file_path(), "a", encoding="utf-8") as fh:
                fh.write(line + "\n")
        except Exception as exc:  # 写盘失败不能静默，否则统计会"看起来是 0"
            global _WRITE_WARNED
            if not _WRITE_WARNED:
                _WRITE_WARNED = True
                import sys as _sys

                print(f"[telemetry] 调用记录写入失败（后续静默）：{exc}", file=_sys.stderr)

    def call(
        self,
        source: str,
        endpoint: str,
        fn: Callable[[], Any],
        extra: Optional[Dict[str, Any]] = None,
        empty_when: Optional[Callable[[Any], bool]] = None,
    ) -> Any:
        """受控执行一次外部调用：限流 → 计时 → 记录 → 返回。

        empty_when: 判定「调用成功但结果为空」的谓词。很多接口额度用尽时
        不抛异常、直接返回空表，不单独标记会让成功率虚高。
        """
        skill = self.caller_skill()
        sem = self.acquire(source)
        started = time.perf_counter()
        try:
            result = fn()
            empty = False
            if empty_when is not None:
                try:
                    empty = bool(empty_when(result))
                except Exception:
                    empty = False
            self.record(
                CallRecord(source=source, endpoint=endpoint, ok=True,
                           ms=(time.perf_counter() - started) * 1000, skill=skill,
                           empty=empty, extra=extra or {})
            )
            return result
        except Exception as exc:
            self.record(
                CallRecord(source=source, endpoint=endpoint, ok=False,
                           ms=(time.perf_counter() - started) * 1000, skill=skill,
                           error=f"{type(exc).__name__}: {exc}", extra=extra or {})
            )
            raise
        finally:
            self.release(sem)

    # ── 内存统计（不读盘，供同进程汇总） ────────────────────
    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            out = {}
            for source, bucket in self._counters.items():
                total = bucket["ok"] + bucket["fail"]
                out[source] = {
                    "calls": total,
                    "ok": bucket["ok"],
                    "fail": bucket["fail"],
                    "success_rate": round(bucket["ok"] / total, 4) if total else None,
                    "avg_ms": round(bucket["ms_sum"] / total, 1) if total else None,
                    "limit": self.limit_of(source).as_dict(),
                }
            return out


_INSTANCE: Optional[Telemetry] = None
_WRITE_WARNED = False
_INSTANCE_LOCK = threading.Lock()


def get_telemetry(root: Optional[str] = None) -> Telemetry:
    global _INSTANCE
    with _INSTANCE_LOCK:
        if _INSTANCE is None:
            _INSTANCE = Telemetry(root=root)
            _INSTANCE.set_limit("tushare", SourceLimit(per_minute=180, max_concurrent=4, min_interval_ms=60))
            _INSTANCE.set_limit("wencai", SourceLimit(per_minute=120, max_concurrent=3, min_interval_ms=100))
            _INSTANCE.set_limit("akshare", SourceLimit(per_minute=300, max_concurrent=6, min_interval_ms=0))
        return _INSTANCE


def reset_telemetry() -> None:
    """测试用：清掉单例。"""
    global _INSTANCE
    with _INSTANCE_LOCK:
        _INSTANCE = None


def read_calls(path: str, limit: int = 100000) -> list:
    rows = []
    if not os.path.isfile(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except Exception:
                continue
            if len(rows) >= limit:
                break
    return rows


def aggregate(rows: list, by: str = "skill") -> Dict[str, Dict[str, Any]]:
    """按 skill 或 source 汇总：调用数、成功率、平均耗时、P95。"""
    buckets: Dict[str, list] = {}
    for row in rows:
        key = str(row.get(by) or "unknown")
        buckets.setdefault(key, []).append(row)
    out = {}
    for key, items in buckets.items():
        ok = sum(1 for r in items if r.get("ok"))
        ms = sorted(float(r.get("ms") or 0) for r in items)
        p95 = ms[int(len(ms) * 0.95) - 1] if ms else 0.0
        empty = sum(1 for r in items if r.get("empty"))
        out[key] = {
            "calls": len(items),
            "ok": ok,
            "fail": len(items) - ok,
            "empty": empty,
            "empty_rate": round(empty / len(items), 4) if items else None,
            "success_rate": round(ok / len(items), 4) if items else None,
            "useful_rate": round((ok - empty) / len(items), 4) if items else None,
            "avg_ms": round(sum(ms) / len(ms), 1) if ms else None,
            "p95_ms": round(p95, 1),
        }
    return out
