"""Stage 3 PyPI 打包元数据、入口点、本地启动器与 CI/OIDC 工作流离线校验。"""
import importlib
import os
try:
    import tomllib
except ModuleNotFoundError:  # Python 3.10 fallback (tomli ships with pytest)
    import tomli as tomllib
import yaml

from manifest import TOOL_VERSION
from taxonomy import list_builtin_taxonomies, load_taxonomy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_pyproject_metadata_version_sync_and_entry_points():
    with open(os.path.join(ROOT, "pyproject.toml"), "rb") as f:
        data = tomllib.load(f)

    proj = data["project"]
    assert proj["name"] == "danmakucurve"
    assert proj["authors"]
    assert proj["keywords"]
    assert proj["classifiers"]
    assert "Repository" in proj["urls"]

    # Version synced across pyproject.toml, CITATION.cff, and manifest.py
    cff = yaml.safe_load(open(os.path.join(ROOT, "CITATION.cff"), encoding="utf-8"))
    assert proj["version"] == str(cff["version"]) == TOOL_VERSION

    # All declared py-modules exist on disk
    for mod_name in data["tool"]["setuptools"]["py-modules"]:
        assert os.path.isfile(os.path.join(ROOT, f"{mod_name}.py")), mod_name

    # All declared script entry points are importable
    for script_name, target in proj["scripts"].items():
        mod_name, fn_name = target.split(":")
        mod = importlib.import_module(mod_name)
        assert callable(getattr(mod, fn_name)), script_name

    # Built-in YAML taxonomies load cleanly
    for name in list_builtin_taxonomies():
        assert len(load_taxonomy(name).labels) >= 2


def test_local_launchers_and_github_workflows_valid():
    assert os.path.isfile(os.path.join(ROOT, "launch_web.bat"))
    assert os.path.isfile(os.path.join(ROOT, "launch_web.command"))

    ci_path = os.path.join(ROOT, ".github", "workflows", "ci.yml")
    pub_path = os.path.join(ROOT, ".github", "workflows", "publish-pypi.yml")
    ci = yaml.safe_load(open(ci_path, encoding="utf-8"))
    pub = yaml.safe_load(open(pub_path, encoding="utf-8"))
    assert "jobs" in ci and "offline-tests" in ci["jobs"]
    assert pub["jobs"]["build-and-publish"]["permissions"]["id-token"] == "write"
    pub_raw = open(pub_path, encoding="utf-8").read()
    assert "pypi-" not in pub_raw.lower() or "pypa/gh-action-pypi-publish" in pub_raw
    assert "api_token" not in pub_raw.lower()
