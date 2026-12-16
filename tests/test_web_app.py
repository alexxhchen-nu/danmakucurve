"""离线测试：验证 pyproject.toml 打包配置与 app.py 网页后端（无需安装 gradio 或联网）。"""
import csv
import os
import sys
import tempfile
import threading
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import app  # noqa: E402
from label import LABELS  # noqa: E402


class TestWebAppAndPackaging(unittest.TestCase):
    def test_pyproject_toml_valid(self):
        path = os.path.join(ROOT, "pyproject.toml")
        self.assertTrue(os.path.isfile(path))
        try:
            import tomllib
        except ImportError:
            # Python < 3.11 fallback: basic structural check
            text = open(path, encoding="utf-8").read()
            self.assertIn('name = "danmakucurve"', text)
            self.assertIn('danmakucurve-web = "danmakucurve.interfaces.app:main"', text)
            return
        with open(path, "rb") as f:
            data = tomllib.load(f)
        self.assertEqual(data["project"]["name"], "danmakucurve")
        scripts = data["project"]["scripts"]
        self.assertEqual(scripts["danmakucurve"], "danmakucurve.runtime.run:main")
        self.assertEqual(scripts["danmakucurve-validate"], "danmakucurve.analytics.validate:main")
        self.assertEqual(scripts["danmakucurve-web"], "danmakucurve.interfaces.app:main")
        self.assertIn("web", data["project"]["optional-dependencies"])
        self.assertIn("llm", data["project"]["optional-dependencies"])
        self.assertIn("app", data["tool"]["setuptools"]["py-modules"])

    def test_analyze_bundled_sample(self):
        preset = next(iter(app.SAMPLE_PRESETS))
        with tempfile.TemporaryDirectory() as d:
            png, csv_path, summary, preview = app.analyze_danmaku(
                source_mode="内置样例",
                preset_name=preset,
                bin_sec=5,
                proportion=True,
                show_neutral=True,
                include_meta=False,
                backend="词表（离线/最快）",
                out_dir=d,
            )
            self.assertTrue(os.path.isfile(png))
            with open(png, "rb") as f:
                self.assertEqual(f.read(8), b"\x89PNG\r\n\x1a\n")
            self.assertTrue(os.path.isfile(csv_path))
            with open(csv_path, encoding="utf-8-sig") as f:
                rows = list(csv.reader(f))
            self.assertEqual(rows[0], ["秒", "弹幕", "情绪"])
            self.assertEqual(len(rows) - 1, 360)
            self.assertIn("360", summary)
            for lab in LABELS:
                self.assertIn(lab, summary)
            self.assertEqual(len(preview), 25)

    def test_analyze_uploaded_xml_with_anonymized_meta(self):
        raw_sender = "deadbeef1234"
        raw_ts = "1700001234"
        xml = (
            '<?xml version="1.0" encoding="UTF-8"?><i>'
            f'<d p="1.5,1,25,16777215,{raw_ts},0,{raw_sender},101">哈哈哈笑死</d>'
            f'<d p="6.2,1,25,16777215,{raw_ts},0,{raw_sender},102">泪目了</d>'
            "</i>"
        )
        with tempfile.TemporaryDirectory() as d:
            up_xml = os.path.join(d, "up.xml")
            with open(up_xml, "w", encoding="utf-8") as f:
                f.write(xml)
            png, csv_path, summary, preview = app.analyze_danmaku(
                source_mode="上传 XML",
                xml_file=up_xml,
                bin_sec=5,
                proportion=False,
                show_neutral=False,
                include_meta=True,
                backend="词表（离线/最快）",
                out_dir=d,
            )
            self.assertTrue(os.path.isfile(png))
            csv_text = open(csv_path, encoding="utf-8-sig").read()
            self.assertNotIn(raw_sender, csv_text)
            self.assertNotIn(raw_ts, csv_text)
            rows = list(csv.reader(csv_text.splitlines()))
            self.assertEqual(rows[0], ["秒", "弹幕", "情绪", "发送时间桶", "匿名发送者"])
            self.assertEqual(len(rows) - 1, 2)
            # Same sender within one run gets consistent 16-hex anonymized hash
            self.assertEqual(rows[1][4], rows[2][4])
            self.assertEqual(len(rows[1][4]), 16)
            self.assertIn("已包含脱敏元数据", summary)
            self.assertEqual(len(preview), 2)

    def test_analyze_input_validation(self):
        with self.assertRaises(ValueError):
            app.analyze_danmaku(source_mode="B 站链接", url_or_bvid="   ")
        with self.assertRaises(ValueError):
            app.analyze_danmaku(source_mode="上传 XML", xml_file=None)
        with self.assertRaises(ValueError):
            app.analyze_danmaku(source_mode="内置样例", bin_sec=0)

    def test_web_taxonomy_switch_custom_rows_and_yaml_export(self):
        from taxonomy import parse_taxonomy_yaml

        with tempfile.TemporaryDirectory() as d:
            csv_in = os.path.join(d, "class.csv")
            with open(csv_in, "w", encoding="utf-8") as f:
                f.write("video_sec,text\n2.0,没听懂能再讲一遍吗\n8.0,原来如此懂了\n12.0,签到\n")

            # 1. Switch built-in template to classroom_feedback
            png, csv_path, summary, preview = app.analyze_danmaku(
                source_mode="上传文件",
                xml_file=csv_in,
                bin_sec=5,
                taxonomy_name="课堂互动反馈（classroom_feedback）",
                out_dir=os.path.join(d, "cls"),
            )
            self.assertTrue(os.path.isfile(png))
            self.assertIn("Confused", summary)
            self.assertIn("Insight", summary)
            self.assertEqual([r[2] for r in preview], ["Confused", "Insight", "Neutral"])

            # 2. Export YAML for built-in template
            yaml_path = app.export_taxonomy_yaml(
                taxonomy_choice="课堂互动反馈（classroom_feedback）",
                out_dir=os.path.join(d, "export_cls"),
            )
            self.assertTrue(os.path.isfile(yaml_path))
            reloaded = parse_taxonomy_yaml(open(yaml_path, encoding="utf-8").read())
            self.assertEqual(reloaded.name, "classroom_feedback")

            # 3. Custom table taxonomy without hand-writing YAML
            custom_rows = [
                ["赞同", "表示同意或支持", "同意, 支持, 说得对", "#7c3aed"],
                ["反对", "表示不同意或质疑", "反对, 不对, 错", "#d97706"],
                ["中立", "其他", "", "#a1a1aa"],
            ]
            csv_stance = os.path.join(d, "stance.csv")
            with open(csv_stance, "w", encoding="utf-8") as f:
                f.write("video_sec,text\n1.0,完全同意这个观点\n6.0,我反对这个说法\n11.0,路过看看\n")
            png2, csv_path2, summary2, preview2 = app.analyze_danmaku(
                source_mode="上传文件",
                xml_file=csv_stance,
                bin_sec=5,
                taxonomy_name="自定义分类（使用下方表格）",
                custom_taxonomy_rows=custom_rows,
                out_dir=os.path.join(d, "custom"),
            )
            self.assertTrue(os.path.isfile(png2))
            self.assertEqual([r[2] for r in preview2], ["赞同", "反对", "中立"])
            self.assertIn("赞同", summary2)

            yaml_custom = app.export_taxonomy_yaml(
                taxonomy_choice="自定义分类（使用下方表格）",
                custom_rows=custom_rows,
                out_dir=os.path.join(d, "export_custom"),
            )
            reloaded_custom = parse_taxonomy_yaml(open(yaml_custom, encoding="utf-8").read())
            self.assertEqual(reloaded_custom.labels, ("赞同", "反对", "中立"))

    def test_llm_backend_passes_probs_to_plot(self):
        preset = next(iter(app.SAMPLE_PRESETS))
        fake_probs = {"开心": 0.7, "惊讶": 0.1, "感动": 0.1, "愤怒": 0.0, "无感": 0.1}

        def fake_label_all_llm(rows, labeler, return_probs=True, taxonomy=None):
            return [(t, txt, "开心", dict(fake_probs)) for t, txt in rows]

        with tempfile.TemporaryDirectory() as d:
            with (
                mock.patch.object(app, "_get_cached_labeler", return_value=object()),
                mock.patch("llm_label.label_all_llm", side_effect=fake_label_all_llm),
                mock.patch.object(app, "plot", wraps=app.plot) as mock_plot,
            ):
                app.analyze_danmaku(
                    source_mode="内置样例",
                    preset_name=preset,
                    bin_sec=5,
                    backend="Qwen 小模型（需 GPU）",
                    out_dir=d,
                )
            self.assertTrue(mock_plot.called)
            passed_probs = mock_plot.call_args.kwargs.get("probs")
            self.assertIsNotNone(passed_probs)
            self.assertEqual(len(passed_probs), 360)
            self.assertEqual(passed_probs[0], fake_probs)

    def test_security_export_sanitization_taxonomy_whitelist_and_custom_table_preserve(self):
        custom_rows = [
            ["赞同", "同意", "同意", "#7c3aed"],
            ["中立", "其他", "", "#a1a1aa"],
        ]
        with tempfile.TemporaryDirectory() as d:
            # 1. Path traversal in custom_name is sanitized inside out_dir
            out_dir = os.path.join(d, "safe_out")
            yaml_path = app.export_taxonomy_yaml(
                taxonomy_choice="__custom__",
                custom_rows=custom_rows,
                custom_name="../../escape/../../evil",
                out_dir=out_dir,
            )
            self.assertEqual(os.path.dirname(os.path.abspath(yaml_path)), os.path.abspath(out_dir))
            stem = os.path.splitext(os.path.basename(yaml_path))[0]
            self.assertRegex(stem, r"^[0-9A-Za-z_-]+$")

            # 2. Arbitrary local file path is rejected by resolve_web_taxonomy & taxonomy_to_table_rows
            local_yaml = os.path.join(d, "secret.yaml")
            with open(local_yaml, "w", encoding="utf-8") as f:
                f.write("name: secret\n")
            with self.assertRaises(ValueError):
                app.resolve_web_taxonomy(local_yaml)
            with self.assertRaises(ValueError):
                app.taxonomy_to_table_rows(local_yaml)
            with self.assertRaises(ValueError):
                app.resolve_web_taxonomy("/etc/passwd")

            # 3. Selecting custom mode preserves user table edits via gr.update() sentinel
            upd1 = app.taxonomy_to_table_rows("__custom__")
            upd2 = app.taxonomy_to_table_rows("自定义分类（使用下方表格）")
            self.assertIsInstance(upd1, dict)
            self.assertEqual(upd1.get("__type__"), "update")
            self.assertEqual(upd2, upd1)

    def test_labeler_cache_lock_temp_dir_cleanup_and_no_unused_time(self):
        self.assertFalse(hasattr(app, "time"))
        self.assertIsInstance(app._LABELER_CACHE_LOCK, type(threading.Lock()))

        # Bounded temp dir cleanup
        orig_max = app._MAX_TEMP_DIRS
        orig_dirs = list(app._TEMP_DIRS)
        created = []
        try:
            app._MAX_TEMP_DIRS = 3
            app._TEMP_DIRS.clear()
            for _ in range(5):
                created.append(app._make_temp_dir(prefix="dc_test_"))
            self.assertFalse(os.path.exists(created[0]))
            self.assertFalse(os.path.exists(created[1]))
            self.assertTrue(os.path.isdir(created[2]))
            self.assertTrue(os.path.isdir(created[3]))
            self.assertTrue(os.path.isdir(created[4]))
        finally:
            import shutil
            for p in created:
                shutil.rmtree(p, ignore_errors=True)
            app._MAX_TEMP_DIRS = orig_max
            app._TEMP_DIRS.clear()
            app._TEMP_DIRS.extend(orig_dirs)

    def test_english_web_mode_and_bundled_data_package(self):
        preset = next(iter(app.SAMPLE_PRESETS))
        with tempfile.TemporaryDirectory() as d:
            png, csv_path, summary, preview = app.analyze_danmaku(
                source_mode="Sample video",
                preset_name=preset,
                bin_sec=5,
                taxonomy_name="English Stream Emotions",
                lang="en",
                out_dir=d,
            )
            self.assertTrue(os.path.isfile(png))
            self.assertTrue(os.path.isfile(csv_path))
            self.assertIn("Total comments:", summary)
            self.assertIn("| Label | Count | Share |", summary)
            self.assertEqual(len(preview), 25)
        self.assertTrue(os.path.isfile(os.path.join(ROOT, "data", "__init__.py")))
        self.assertTrue(os.path.isfile(os.path.join(ROOT, "docs", "tutorial.md")))


if __name__ == "__main__":
    unittest.main()
