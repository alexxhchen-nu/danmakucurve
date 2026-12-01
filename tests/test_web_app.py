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


if __name__ == "__main__":
    unittest.main()
