"""Shared helpers."""
import time
from typing import Any


def envelope(data: Any, fresh: bool = True, **meta: Any) -> dict:
    """Uniform API envelope: {data, meta:{fresh, ts, ...}}."""
    return {"data": data, "meta": {"fresh": fresh, "ts": int(time.time()), **meta}}
