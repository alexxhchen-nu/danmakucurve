"""DanmakuCurve：一个 B 站视频的弹幕 -> 情绪曲线 PNG。

用法：
  python run.py --url https://www.bilibili.com/video/BV1614y197xJ
  python run.py --xml data/sample_BV1614y197xJ.xml
可选：--bin 10（每段秒数） --out output/curve.png --csv output/labels.csv
      --llm（使用本地小模型并导出 5 类概率） --proportion（情绪占比视图） --show-neutral（显示无感基线）
      --include-meta（导出分桶发送时间与双盐脱敏发送者） --meta-bucket-sec 3600 --meta-salt <salt>
"""
import argparse
import os
from collections import Counter

from danmaku import fetch_xml, parse_xml, parse_xml_with_metadata
from label import LABELS, label_all, write_csv
from curve import plot

HERE = os.path.dirname(os.path.abspath(__file__))


def main(argv=None):
    ap = argparse.ArgumentParser()
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--url", help="B 站视频链接或 BV 号")
    src.add_argument("--xml", help="已保存的弹幕 XML 文件")
    src.add_argument("--batch", nargs="+", help="多视频批量模式：多个链接/BV 号/XML 路径，或单个 .txt 清单文件")
    ap.add_argument("--bin", type=int, default=10)
    ap.add_argument("--out", default=os.path.join(HERE, "output", "curve.png"))
    ap.add_argument("--csv", default=os.path.join(HERE, "output", "labels.csv"))
    ap.add_argument("--out-dir", default=os.path.join(HERE, "output", "batch"), help="批量模式输出目录")
    ap.add_argument("--workers", type=int, default=3, help="批量模式并发抓取线程数（默认 3）")
    ap.add_argument("--title", default="")
    ap.add_argument("--llm", action="store_true", help="使用本地 Qwen 模型标注并在 CSV 中导出 5 类概率")
    ap.add_argument("--proportion", action="store_true", help="纵轴显示各情绪占总弹幕比例")
    ap.add_argument("--show-neutral", action="store_true", help="在情绪曲线中显示无感基线")
    ap.add_argument("--include-meta", action="store_true", help="在 CSV 中保留时间分桶与双盐脱敏发送者哈希")
    ap.add_argument("--meta-bucket-sec", type=int, default=3600, help="发送时间分桶秒数（必须 > 1，默认 3600）")
    ap.add_argument("--meta-salt", default=None, help="可选主盐（省略时每轮生成临时随机盐）")
    a = ap.parse_args(argv)

    if a.batch:
        from batch import run_batch

        labeler = None
        backend_name = None
        if a.llm:
            from llm_label import DEFAULT_MODEL, LLMLabeler

            labeler = LLMLabeler()
            backend_name = DEFAULT_MODEL.split("/")[-1] + "+笑类词表"
        report = run_batch(
            a.batch,
            out_dir=a.out_dir,
            bin_sec=a.bin,
            proportion=a.proportion,
            show_neutral=a.show_neutral,
            include_meta=a.include_meta,
            meta_bucket_sec=a.meta_bucket_sec,
            meta_salt=a.meta_salt,
            labeler=labeler,
            backend_name=backend_name,
            max_workers=a.workers,
        )
        print(f"批量完成：成功 {len(report['results'])} 个，失败 {len(report['errors'])} 个")
        print(f"汇总表: {report['summary_csv']}")
        for err in report["errors"]:
            print(f"  失败 {err['target']}: {err['error']}")
        return report

    if a.url:
        try:
            title, xml_text = fetch_xml(a.url)
        except Exception as e:  # 网络被挡、B 站报错等
            raise SystemExit(f"抓不到弹幕（{type(e).__name__}: {e}）。"
                             f"可以先把弹幕 XML 存下来，再用 --xml 文件 来跑。")
    else:
        title = os.path.basename(a.xml)
        with open(a.xml, encoding="utf-8") as f:
            xml_text = f.read()

    if a.include_meta:
        meta_rows = parse_xml_with_metadata(
            xml_text, bucket_sec=a.meta_bucket_sec, primary_salt=a.meta_salt
        )
        rows = [(sec, txt) for sec, txt, _, _ in meta_rows]
        metadata = [(tb, anon) for _, _, tb, anon in meta_rows]
    else:
        rows = parse_xml(xml_text)
        metadata = None

    probs = None
    if a.llm:
        from llm_label import LLMLabeler, label_all_llm

        labeler = LLMLabeler()
        scored = label_all_llm(rows, labeler, return_probs=True)
        labeled = [(t, txt, lab) for t, txt, lab, _ in scored]
        probs = [p for _, _, _, p in scored]
    else:
        labeled = label_all(rows)

    write_csv(a.csv, labeled, probs=probs, metadata=metadata)
    plot(
        labeled,
        a.out,
        title=a.title or title,
        bin_sec=a.bin,
        show_neutral=a.show_neutral,
        proportion=a.proportion,
    )

    c = Counter(lab for _, _, lab in labeled)
    print(f"{len(labeled)} 条弹幕 | " + " ".join(f"{l} {c[l]}" for l in LABELS))
    print(f"图: {a.out}\n表: {a.csv}")
    return labeled


if __name__ == "__main__":
    main()
