"""Backward-compatibility shim for danmakucurve.interfaces.app."""
import os as _os
import sys as _sys

_SRC_DIR = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "src")
if _os.path.isdir(_SRC_DIR) and _SRC_DIR not in _sys.path:
    _sys.path.insert(0, _SRC_DIR)

from danmakucurve.interfaces import app as _impl

if __name__ == "__main__":
    _impl.main()
else:
    _sys.modules[__name__] = _impl
