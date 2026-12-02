"""离线测试：验证 pyproject.toml 打包配置与 app.py 网页后端（无需安装 gradio 或联网）。"""
import csv
import os
import sys
import tempfile
import unittest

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
            self.assertIn('danmakucurve-web = "app:main"', text)
            return
        with open(path, "rb") as f:
            data = tomllib.load(f)
        self.assertEqual(data["project"]["name"], "danmakucurve")
        scripts = data["project"]["scripts"]
        self.assertEqual(scripts["danmakucurve"], "run:main")
        self.assertEqual(scripts["danmakucurve-validate"], "validate:main")
        self.assertEqual(scripts["danmakucurve-web"], "app:main")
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


if __name__ == "__main__":
    unittest.main()
