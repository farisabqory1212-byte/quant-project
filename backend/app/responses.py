"""stdlib-JSON response renderer (orjson replacement).

Why: the Vercel build image resolves to CPython 3.15 (aarch64), where
orjson only ships manylinux_2_39 wheels (the image's older glibc rejects
them) and its sdist requires rustc 1.95 (the image has 1.92), so the
build fails with "[BUILD_UTILS_SPAWN_1] uv pip install exited with 1".
.python-version is ignored by that image, so orjson cannot be rescued by
pinning Python. This module keeps the JSON rendering behavior of
ORJSONResponse while serializing numpy/pandas values that orjson handled
via OPT_SERIALIZE_NUMPY. Do not re-add orjson unless Vercel ships a
compatible wheel or honors .python-version again.
"""
import json
from datetime import date, datetime
from typing import Any

import numpy as np
from fastapi.responses import JSONResponse


def _default(obj: Any) -> Any:
    """json.dumps default= hook: convert common non-JSON types."""
    if isinstance(obj, np.generic):  # np.int64, np.float32, np.bool_, ...
        return obj.item()
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    if isinstance(obj, (set, frozenset)):
        return sorted(obj, key=repr)
    if isinstance(obj, bytes):
        return obj.decode("utf-8", "replace")
    return str(obj)


class FastJSONResponse(JSONResponse):
    """Drop-in replacement for ORJSONResponse using the stdlib json module."""

    def render(self, content: Any) -> bytes:
        return json.dumps(
            content,
            default=_default,
            ensure_ascii=False,
            allow_nan=False,
            separators=(",", ":"),
        ).encode("utf-8")
