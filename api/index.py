"""Vercel entrypoint.

Exposes the FastAPI app from backend/app/main.py to Vercel's Python
runtime (Fluid compute). vercel.json rewrites /api/* and /ws/* to this
function; the platform passes the ORIGINAL request path to the ASGI
app, so FastAPI's own routers match without any URL rewriting here.
"""
import os
import sys

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.main import app  # noqa: E402,F401  -- ASGI entrypoint detected by Vercel
