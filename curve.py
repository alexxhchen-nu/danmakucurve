"""按视频时间分段，统计每段各情绪条数或占比，画成 PNG。"""
import math
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager

from label import LABELS

# 紫色为主色（开心），其余三色用来区分；已检查色盲可分辨
COLORS = {"开心": "#7c3aed", "惊讶": "#0891b2", "感动": "#db2777",
          "愤怒": "#d97706", "无感": "#a1a1aa"}
BAR = "#ede9fe"  # 每段弹幕总数的底色（浅紫）

_CJK = ["WenQuanYi Zen Hei", "Noto Sans CJK SC", "Noto Sans CJK JP", "Noto Sans SC", "PingFang SC",
        "Microsoft YaHei", "SimHei", "Heiti SC", "Source Han Sans SC"]


def _set_cjk_font():
    # Colab 装完 fonts-noto-cjk 后，matplotlib 还不认识，手动登记一下
    import glob
    for path in glob.glob("/usr/share/fonts/**/*CJK*", recursive=True):
        try:
            font_manager.fontManager.addfont(path)
        except Exception:
            pass
    have = {f.name for f in font_manager.fontManager.ttflist}
    for name in _CJK:
        if name in have:
            # 英文和数字用 DejaVu Sans（matplotlib 自带），中文字符自动回退到中文字体
            plt.rcParams["font.family"] = ["DejaVu Sans", name]
            plt.rcParams["axes.unicode_minus"] = False
            return True
    return False


def _validate_bin_sec(bin_sec):
    if (
        isinstance(bin_sec, bool)
        or not isinstance(bin_sec, (int, float))
        or not math.isfinite(bin_sec)
        or bin_sec <= 0
    ):
        raise ValueError(f"bin_sec 必须是大于 0 的有限数值，当前为: {bin_sec!r}")


def bin_counts(labeled, bin_sec=10, duration=None):
    """-> (起点秒数列表, {情绪: [每段条数]})"""
    _validate_bin_sec(bin_sec)
    if duration is not None:
        if (
            isinstance(duration, bool)
            or not isinstance(duration, (int, float))
            or not math.isfinite(duration)
            or duration < 0
        ):
            raise ValueError(f"duration 必须是非负有限数值，当前为: {duration!r}")
    for row in labeled:
        t = row[0]
        if isinstance(t, bool) or not isinstance(t, (int, float)) or not math.isfinite(t) or t < 0:
            raise ValueError(f"弹幕视频时间戳必须是非负有限数值，当前为: {t!r}")
    end = duration if duration else (max(row[0] for row in labeled) if labeled else 0)
    n = int(end // bin_sec) + 1
    counts = {lab: [0] * n for lab in LABELS}
    for row in labeled:
        t, lab = row[0], row[2]
        i = min(int(t // bin_sec), n - 1)
        counts[lab][i] += 1
    return [i * bin_sec for i in range(n)], counts


def bin_proportions(labeled, bin_sec=10, duration=None):
    """-> (起点秒数列表, {情绪: [每段占比]})；分母为 5 类弹幕总数，空段返回 0.0。"""
    starts, counts = bin_counts(labeled, bin_sec=bin_sec, duration=duration)
    n = len(starts)
    totals = [sum(counts[lab][i] for lab in LABELS) for i in range(n)]
    props = {
        lab: [counts[lab][i] / totals[i] if totals[i] > 0 else 0.0 for i in range(n)]
        for lab in LABELS
    }
    return starts, props


def plot(labeled, out_png, title="", bin_sec=10, show_neutral=False, proportion=False):
    _validate_bin_sec(bin_sec)
    starts, counts = bin_counts(labeled, bin_sec=bin_sec)
    total = [sum(counts[l][i] for l in LABELS) for i in range(len(starts))]
    _set_cjk_font()
    fig, ax = plt.subplots(figsize=(11, 4.5), dpi=150)
    labs = [l for l in LABELS if show_neutral or l != "无感"]
    if proportion:
        _, props = bin_proportions(labeled, bin_sec=bin_sec)
        for lab in labs:
            ax.plot(starts, props[lab], marker="o", ms=3, lw=2, color=COLORS[lab], label=lab)
        ax.set_ylim(0, 1.05)
        ax.set_ylabel("情绪占比")
        ax2 = ax.twinx()
        ax2.bar(starts, total, width=bin_sec * 0.9, align="edge", color=BAR,
                alpha=0.65, label="全部弹幕", zorder=0)
        ax2.set_ylabel("全部弹幕条数")
        ax.set_zorder(ax2.get_zorder() + 1)
        ax.patch.set_visible(False)
        ax.spines["top"].set_visible(False)
        ax2.spines["top"].set_visible(False)
        h1, l1 = ax.get_legend_handles_labels()
        h2, l2 = ax2.get_legend_handles_labels()
        ax.legend(h1 + h2, l1 + l2, ncol=6, loc="upper right", frameon=False, fontsize=9)
    else:
        for lab in labs:
            ax.plot(starts, counts[lab], marker="o", ms=3, lw=2, color=COLORS[lab], label=lab)
        ax.bar(starts, total, width=bin_sec * 0.9, align="edge", color=BAR,
               label="全部弹幕", zorder=0)
        ax.set_ylabel("弹幕条数")
        ax.legend(ncol=6, loc="upper right", frameon=False, fontsize=9)
        ax.spines[["top", "right"]].set_visible(False)
    ax.set_xlabel(f"视频时间（秒，每 {bin_sec} 秒一段）")
    ax.set_title(title or "弹幕情绪曲线")
    fig.tight_layout()
    parent = os.path.dirname(os.path.abspath(out_png))
    if parent:
        os.makedirs(parent, exist_ok=True)
    fig.savefig(out_png)
    plt.close(fig)
    return out_png
