"""Path resolution helper for source checkouts, editable installs, Colab, and PyPI wheels."""
from __future__ import annotations

import os


def get_project_root() -> str:
    """Locate the directory containing bundled ``taxonomies/`` and ``data/`` assets."""
    cur = os.path.dirname(os.path.abspath(__file__))
    for _ in range(6):
        if os.path.isdir(os.path.join(cur, "taxonomies")) and os.path.isdir(os.path.join(cur, "data")):
            return cur
        parent = os.path.dirname(cur)
        if not parent or parent == cur:
            break
        cur = parent
    cur = os.path.dirname(os.path.abspath(__file__))
    for _ in range(6):
        if os.path.isdir(os.path.join(cur, "taxonomies")):
            return cur
        parent = os.path.dirname(cur)
        if not parent or parent == cur:
            break
        cur = parent
    return os.getcwd()
