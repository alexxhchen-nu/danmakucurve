"""离线测试：多视频批量并发抓取、跨视频去重推理、错误隔离与汇总表输出。"""
import csv
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from batch import parse_targets, run_batch  # noqa: E402
from label import LABELS  # noqa: E402
import run  # noqa: E402

SAMPLE_1 = os.path.join(ROOT, "data", "sample_BV1JjZsYHEHE.xml")
SAMPLE_2 = os.path.join(ROOT, "data", "sample_BV1YNZvYzELw.xml")


class _MockLabeler:
    def __init__(self):
        self.calls = []

    def label_texts_with_probs(self, texts, progress=None):
        self.calls.append(list(texts))
        out = []
        for t in texts:
            lab = "开心" if "哈" in t else "无感"
            probs = {k: (0.8 if k == lab else 0.05) for k in LABELS}
            out.append((lab, probs))
        if progress:
            progress(len(texts), len(texts))
        return out


class TestBatchMode(unittest.TestCase):
    def test_parse_targets_string_and_txt(self):
        self.assertEqual(parse_targets("BV1JjZsYHEHE, BV1614y197xJ\nBV1YNZvYzELw"), [
            "BV1JjZsYHEHE", "BV1614y197xJ", "BV1YNZvYzELw",
        ])
        with tempfile.TemporaryDirectory() as d:
            txt = os.path.join(d, "list.txt")
            with open(txt, "w", encoding="utf-8") as f:
                f.write("# comment\nBV1JjZsYHEHE\n\nBV1YNZvYzELw\n")
            self.assertEqual(parse_targets([txt]), ["BV1JjZsYHEHE", "BV1YNZvYzELw"])

    def test_batch_local_samples_and_summary(self):
        with tempfile.TemporaryDirectory() as d:
            report = run_batch(
                [SAMPLE_1, SAMPLE_2],
                out_dir=d,
                bin_sec=5,
                proportion=True,
                show_neutral=True,
                max_workers=2,
            )
            self.assertEqual(len(report["results"]), 2)
            self.assertEqual(report["errors"], [])
            self.assertTrue(os.path.isfile(report["summary_csv"]))
            for r in report["results"]:
                self.assertTrue(os.path.isfile(r["png"]))
                self.assertTrue(os.path.isfile(r["csv"]))
            with open(report["summary_csv"], encoding="utf-8-sig") as f:
                rows = list(csv.DictReader(f))
            self.assertEqual(len(rows), 2)
            self.assertEqual(int(rows[0]["弹幕数"]), 360)
            self.assertEqual(int(rows[1]["弹幕数"]), 332)

    def test_batch_cross_video_dedup_llm_and_error_isolation(self):
        xml_a = '<?xml version="1.0" encoding="UTF-8"?><i><d p="1.0,1,25,16777215">哈哈哈</d><d p="2.0,1,25,16777215">路过</d></i>'
        xml_b = '<?xml version="1.0" encoding="UTF-8"?><i><d p="3.0,1,25,16777215">哈哈哈</d><d p="4.0,1,25,16777215">测试</d></i>'

        def fake_fetch(target):
            if target == "BV1aaaaaaaaaa":
                return "视频A", xml_a
            if target == "BV1bbbbbbbbbb":
                return "视频B", xml_b
            raise RuntimeError("network blocked")

        mock = _MockLabeler()
        with tempfile.TemporaryDirectory() as d:
            report = run_batch(
                ["BV1aaaaaaaaaa", "BV1cccccccccc", "BV1bbbbbbbbbb"],
                out_dir=d,
                bin_sec=5,
                labeler=mock,
                backend_name="MockLLM",
                max_workers=3,
                fetcher=fake_fetch,
            )
            # Only ONE batched LLM call across both successful videos, with 3 unique texts ("哈哈哈", "路过", "测试")
            self.assertEqual(len(mock.calls), 1)
            self.assertEqual(set(mock.calls[0]), {"哈哈哈", "路过", "测试"})
            self.assertEqual(len(report["results"]), 2)
            self.assertEqual(len(report["errors"]), 1)
            self.assertEqual(report["errors"][0]["target"], "BV1cccccccccc")
            # Verify 5-class probability columns exported
            with open(report["results"][0]["csv"], encoding="utf-8-sig") as f:
                header = next(csv.reader(f))
            self.assertEqual(header, ["秒", "弹幕", "情绪"] + [f"概率_{lab}" for lab in LABELS])

    def test_cli_batch_end_to_end(self):
        with tempfile.TemporaryDirectory() as d:
            report = run.main([
                "--batch", SAMPLE_1, SAMPLE_2,
                "--out-dir", d,
                "--bin", "5",
                "--proportion",
                "--show-neutral",
            ])
            self.assertEqual(len(report["results"]), 2)
            self.assertTrue(os.path.isfile(os.path.join(d, "batch_summary.csv")))
            self.assertTrue(os.path.isfile(os.path.join(d, "run_manifest.json")))

    def test_batch_resume_skips_completed_reruns_corrupted_and_warns_taxonomy_mismatch(self):
        xml_a = '<?xml version="1.0" encoding="UTF-8"?><i><d p="1.0,1,25,16777215">哈哈哈</d></i>'
        xml_b = '<?xml version="1.0" encoding="UTF-8"?><i><d p="2.0,1,25,16777215">泪目了</d></i>'
        xml_c = '<?xml version="1.0" encoding="UTF-8"?><i><d p="3.0,1,25,16777215">卧槽绝了</d></i>'

        fetch_calls = []
        fail_c = {"flag": True}

        def fake_fetch(target):
            fetch_calls.append(target)
            if target == "BV1aaaaaaaaaa":
                return "A", xml_a
            if target == "BV1bbbbbbbbbb":
                return "B", xml_b
            if target == "BV1cccccccccc":
                if fail_c["flag"]:
                    raise RuntimeError("transient network error")
                return "C", xml_c
            raise RuntimeError("unknown")

        with tempfile.TemporaryDirectory() as d:
            cache_db = os.path.join(d, "cache.sqlite")
            # Round 1: A and B succeed, C fails
            r1 = run_batch(
                ["BV1aaaaaaaaaa", "BV1bbbbbbbbbb", "BV1cccccccccc"],
                out_dir=d,
                bin_sec=5,
                fetcher=fake_fetch,
                cache_db=cache_db,
            )
            self.assertEqual(len(r1["results"]), 2)
            self.assertEqual(len(r1["errors"]), 1)
            self.assertEqual(set(fetch_calls), {"BV1aaaaaaaaaa", "BV1bbbbbbbbbb", "BV1cccccccccc"})
            self.assertEqual(len(fetch_calls), 3)

            # Round 2: C recovers, resume skips A and B without re-fetching them
            fetch_calls.clear()
            fail_c["flag"] = False
            r2 = run_batch(
                ["BV1aaaaaaaaaa", "BV1bbbbbbbbbb", "BV1cccccccccc"],
                out_dir=d,
                bin_sec=5,
                fetcher=fake_fetch,
                cache_db=cache_db,
                resume=True,
            )
            self.assertEqual(r2["resumed_skipped"], 2)
            self.assertEqual(fetch_calls, ["BV1cccccccccc"])
            self.assertEqual(len(r2["results"]), 3)
            self.assertEqual(r2["errors"], [])
            with open(r2["summary_csv"], encoding="utf-8-sig") as f:
                summary_rows = list(csv.DictReader(f))
            self.assertEqual(len(summary_rows), 3)

            # Round 3: Delete B's PNG to simulate corrupted/incomplete output -> only B reruns
            os.remove(r2["results"][1]["png"])
            fetch_calls.clear()
            r3 = run_batch(
                ["BV1aaaaaaaaaa", "BV1bbbbbbbbbb", "BV1cccccccccc"],
                out_dir=d,
                bin_sec=5,
                fetcher=fake_fetch,
                no_cache=True,
                resume=True,
            )
            self.assertEqual(r3["resumed_skipped"], 2)
            self.assertEqual(fetch_calls, ["BV1bbbbbbbbbb"])
            self.assertTrue(os.path.isfile(r3["results"][1]["png"]))

            # Round 4: Switching taxonomy on --resume emits taxonomy_hash mismatch warning
            r4 = run_batch(
                ["BV1aaaaaaaaaa"],
                out_dir=d,
                bin_sec=5,
                taxonomy="classroom_feedback",
                fetcher=fake_fetch,
                resume=True,
            )
            self.assertTrue(any("taxonomy_hash" in w for w in r4["warnings"]))
            # Resumed results include sparsity key
            self.assertIn("sparsity", r2["results"][0])

    def test_batch_resume_requires_calibration_artifacts_when_calibrate_set(self):
        xml_a = '<?xml version="1.0" encoding="UTF-8"?><i><d p="1.0,1,25,16777215">哈哈哈</d><d p="6.0,1,25,16777215">泪目了</d></i>'
        fetch_calls = []

        def fake_fetch(target):
            fetch_calls.append(target)
            return "A", xml_a

        with tempfile.TemporaryDirectory() as d:
            # First run with calibrate_method="soft_avg" + labeler -> creates bin_stats & calibrated_curve
            r1 = run_batch(
                ["BV1JjZsYHEHE"],
                out_dir=d,
                bin_sec=5,
                fetcher=fake_fetch,
                labeler=_MockLabeler(),
                calibrate_method="soft_avg",
                bootstrap_n=0,
            )
            self.assertEqual(r1["errors"], [])
            self.assertEqual(len(r1["results"]), 1)
            bin_stats = os.path.join(d, "bin_stats_BV1JjZsYHEHE.csv")
            cal_json = os.path.join(d, "calibrated_curve_BV1JjZsYHEHE.json")
            self.assertTrue(os.path.isfile(bin_stats))
            self.assertTrue(os.path.isfile(cal_json))

            # Resume with both calibration artifacts present -> skips
            fetch_calls.clear()
            r2 = run_batch(
                ["BV1JjZsYHEHE"],
                out_dir=d,
                bin_sec=5,
                fetcher=fake_fetch,
                labeler=_MockLabeler(),
                calibrate_method="soft_avg",
                bootstrap_n=0,
                resume=True,
            )
            self.assertEqual(r2["resumed_skipped"], 1)
            self.assertEqual(fetch_calls, [])

            # Delete calibrated_curve JSON -> resume must rerun
            os.remove(cal_json)
            r3 = run_batch(
                ["BV1JjZsYHEHE"],
                out_dir=d,
                bin_sec=5,
                fetcher=fake_fetch,
                labeler=_MockLabeler(),
                calibrate_method="soft_avg",
                bootstrap_n=0,
                resume=True,
            )
            self.assertEqual(r3["resumed_skipped"], 0)
            self.assertEqual(fetch_calls, ["BV1JjZsYHEHE"])
            self.assertTrue(os.path.isfile(cal_json))

    def test_batch_per_item_plot_failure_isolated_into_errors(self):
        from unittest import mock

        xml_a = '<?xml version="1.0" encoding="UTF-8"?><i><d p="1.0,1,25,16777215">哈哈哈</d></i>'
        xml_b = '<?xml version="1.0" encoding="UTF-8"?><i><d p="2.0,1,25,16777215">泪目了</d></i>'

        def fake_fetch(target):
            return ("A", xml_a) if target == "BV1JjZsYHEHE" else ("B", xml_b)

        import batch as batch_mod

        real_plot = batch_mod.plot

        def flaky_plot(labeled, png_path, *args, **kwargs):
            if "BV1JjZsYHEHE" in png_path:
                raise RuntimeError("plot disk error")
            return real_plot(labeled, png_path, *args, **kwargs)

        with tempfile.TemporaryDirectory() as d:
            with mock.patch.object(batch_mod, "plot", side_effect=flaky_plot):
                report = run_batch(
                    ["BV1JjZsYHEHE", "BV1YNZvYzELw"],
                    out_dir=d,
                    bin_sec=5,
                    fetcher=fake_fetch,
                )
            self.assertEqual(len(report["results"]), 1)
            self.assertEqual(report["results"][0]["slug"], "BV1YNZvYzELw")
            self.assertEqual(len(report["errors"]), 1)
            self.assertEqual(report["errors"][0]["target"], "BV1JjZsYHEHE")
            self.assertIn("plot disk error", report["errors"][0]["error"])

    def test_cli_batch_forwards_platform_and_fetch_many_tallies_cache_stats(self):
        from unittest import mock
        import batch as batch_mod
        from cache import DanmakuCache

        captured_platforms = []
        real_load_corpus = batch_mod.load_corpus

        def spy_load_corpus(*args, **kwargs):
            captured_platforms.append(kwargs.get("platform"))
            return real_load_corpus(*args, **kwargs)

        with tempfile.TemporaryDirectory() as d:
            with mock.patch.object(batch_mod, "load_corpus", side_effect=spy_load_corpus):
                run.main([
                    "--batch", SAMPLE_1,
                    "--platform", "bilibili",
                    "--out-dir", d,
                    "--bin", "5",
                ])
            self.assertEqual(captured_platforms, ["bilibili"])

            # Verify fetch_many multi-threaded cache_stats tallying
            db = os.path.join(d, "fetch_stats.sqlite")
            xml = '<?xml version="1.0" encoding="UTF-8"?><i><d p="1.0,1,25,16777215">哈哈哈</d></i>'
            targets = [f"BV100000000{i}" for i in range(6)]
            with DanmakuCache(db) as c:
                stats1 = {"fetch_hits": 0, "fetch_misses": 0}
                batch_mod.fetch_many(targets, max_workers=4, fetcher=lambda t: (t, xml), cache=c, cache_stats=stats1)
                self.assertEqual(stats1, {"fetch_hits": 0, "fetch_misses": 6})

                stats2 = {"fetch_hits": 0, "fetch_misses": 0}
                batch_mod.fetch_many(targets, max_workers=4, fetcher=lambda t: (t, xml), cache=c, cache_stats=stats2)
                self.assertEqual(stats2, {"fetch_hits": 6, "fetch_misses": 0})

    def test_batch_delegates_cache_to_labeler(self):
        xml_a = '<?xml version="1.0" encoding="UTF-8"?><i><d p="1.0,1,25,16777215">测试句</d></i>'
        seen_kwargs = []

        class _CacheAwareLabeler:
            backend_id = "cache-aware"

            def label_texts_with_probs(self, texts, progress=None, taxonomy=None, cache=None, cache_stats=None):
                seen_kwargs.append({"cache": cache, "cache_stats": cache_stats, "taxonomy": taxonomy})
                if cache_stats is not None:
                    cache_stats["label_misses"] = cache_stats.get("label_misses", 0) + len(texts)
                return [("无感", {k: (1.0 if k == "无感" else 0.0) for k in LABELS}) for _ in texts]

        with tempfile.TemporaryDirectory() as d:
            db = os.path.join(d, "delegated.sqlite")
            report = run_batch(
                ["BV1aaaaaaaaaa"],
                out_dir=d,
                bin_sec=5,
                fetcher=lambda _t: ("A", xml_a),
                labeler=_CacheAwareLabeler(),
                cache_db=db,
            )
            self.assertEqual(len(seen_kwargs), 1)
            self.assertIsNotNone(seen_kwargs[0]["cache"])
            self.assertIs(seen_kwargs[0]["cache_stats"], report["cache_stats"])
            self.assertIsNotNone(seen_kwargs[0]["taxonomy"])
            self.assertEqual(report["cache_stats"]["label_misses"], 1)


if __name__ == "__main__":
    unittest.main()
