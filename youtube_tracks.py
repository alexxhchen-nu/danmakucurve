"""Backward-compatibility shim for danmakucurve.sources.youtube_tracks."""
import os as _os
import sys as _sys

_SRC_DIR = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "src")
if _os.path.isdir(_SRC_DIR) and _SRC_DIR not in _sys.path:
    _sys.path.insert(0, _SRC_DIR)

from danmakucurve.sources import youtube_tracks as _impl

_sys.modules[__name__] = _impl
