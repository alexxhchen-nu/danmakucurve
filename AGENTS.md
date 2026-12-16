# AGENTS.md — Repository Discipline & Continuity Guide

- **Repository**: `alexxhchen-nu/danmakucurve` (PyPI: `danmakucurve`)
- **Last Updated**: `2026-12-16T06:55:00-06:00`
- **Active Release**: `v2.0.2` (tag `v2.0.2`: focus-only multi-video compare hints, hardened `IndexedDB` persistence with cross-session deduplication, `BroadcastChannel` sync & `Clear All`)

This file defines the non-negotiable engineering invariants, verification commands, and handoff rules for any AI agent or human contributor working in this repository.

## 1. Repository Map

| Layer | Files | Responsibility |
|---|---|---|
| Package Core (`src/danmakucurve/`) | `sources/`, `nlp/`, `analytics/`, `runtime/`, `interfaces/`, `_paths.py` | Canonical v2.0 package layout (ingestion, taxonomy/discovery/labeling, calibration/curves, cache/batch/manifest, FastAPI/Gradio interfaces) |
| Root Compatibility Shims | `danmaku.py`, `importers.py`, `adapters.py`, `youtube_tracks.py`, `taxonomy.py`, `discover.py`, `label.py`, `llm_label.py`, `vllm_label.py`, `distill.py`, `curve.py`, `calibrate.py`, `validate.py`, `cache.py`, `manifest.py`, `batch.py`, `run.py`, `app.py`, `api.py` | Thin module-alias shims (`sys.modules[__name__] = _impl`) preserving zero-breaking `from danmaku import ...` & Colab/CLI compatibility |
| Assets, UI & Notebooks | `taxonomies/*.yaml`, `data/*.xml`, `web/`, `make_notebook.py`, `DanmakuCurve.ipynb`, `modal_app.py`, `Dockerfile` | Built-in taxonomies & non-political samples, React + ECharts Studio UI, Colab generator & cloud runners |
| Specs, Docs & Continuity | `openspec/specs/`, `docs/tutorial.md`, `docs/scaling-roadmap.md`, `docs/WORKLOG.md`, `HANDOFF.md` | 13 OpenSpec capability specs, bilingual user tutorial, roadmap/backlog, timestamped worklog & session handoff |
| Knowledge Store | `.compound-engineering/artifacts/solutions/` | Documented solutions to past problems (bugs, best practices, workflow patterns), organized by category with YAML frontmatter (`module`, `tags`, `problem_type`); useful when implementing or debugging in a documented area |

## 2. Hard Invariants (Do Not Break)

1. **Three-way version sync**: `pyproject.toml` (`project.version`), `CITATION.cff` (`version`), and `manifest.py` (`TOOL_VERSION`) MUST hold the exact same version string (enforced by `tests/test_packaging.py`).
2. **Notebook sync & cross-OS LF determinism**: Whenever any bundled Python module or `taxonomies/*.yaml` changes, re-run `.venv\Scripts\python.exe make_notebook.py` (or `python make_notebook.py`) to rebuild `DanmakuCurve.ipynb`. `make_notebook.py` normalizes CRLF to LF before base64 encoding so Linux CI and Windows local runs match identically (enforced by `tests/test_css_improvements.py::test_r5_docs_and_notebook_sync`).
3. **Bundled package data**: Both `taxonomies/*.yaml` and `data/*.xml` MUST stay declared in `pyproject.toml` (`packages` + `package-data`) so `uvx --from "danmakucurve[web]" danmakucurve-web` works offline out of the box.
4. **Security & privacy**:
   - Reject XML containing `<!DOCTYPE` or `<!ENTITY` before `ET.fromstring`.
   - Never persist raw sender IDs, salts, API keys, or tokens into `run_manifest.json`, CSVs, or git.
   - Keep Gradio taxonomy selection whitelisted to built-in presets or `__custom__`, and sanitize exported filenames.
5. **Intended scope**: Keep all bundled samples, docs, and examples strictly non-political (entertainment, daily life, animals, lectures, livestreams).

## 3. Standard Verification Commands

```bash
# 1. Full offline test suite (Windows venv; on Linux/macOS use `python -m pytest tests -v`)
.venv\Scripts\python.exe -m pytest tests -v

# 2. Rebuild Colab notebook after editing any bundled module
.venv\Scripts\python.exe make_notebook.py

# 3. Validate all OpenSpec specifications strictly
openspec validate --all --strict

# 4. Verify wheel contents include both taxonomies/*.yaml and data/*.xml
uv build --wheel --out-dir /tmp/dc_wheel_check
```

## 4. Release Checklist (PyPI OIDC + GitHub Release)

1. Bump version in `pyproject.toml`, `CITATION.cff`, and `manifest.py`.
2. Write bilingual release notes in `docs/releases/vX.Y.Z.md`.
3. Rebuild `DanmakuCurve.ipynb` and run full `pytest tests -v` + `openspec validate --all --strict`.
4. Commit and push `main`; wait for `CI` (Python 3.10 / 3.11 / 3.12) to pass.
5. Create and push an annotated tag `git tag -a vX.Y.Z -m "DanmakuCurve vX.Y.Z" && git push origin vX.Y.Z` (triggers `.github/workflows/publish-pypi.yml` via PyPI Trusted Publisher OIDC in the `pypi` GitHub environment).
6. Verify `https://pypi.org/pypi/danmakucurve/X.Y.Z/json` returns HTTP 200, then create the GitHub Release via `gh release create vX.Y.Z --notes-file docs/releases/vX.Y.Z.md --latest`.
7. Update `HANDOFF.md` and prepend a timestamped entry to `docs/WORKLOG.md`.

## 5. Session Continuity Rule (Mandatory)

At the end of every milestone, release, or multi-file change:
1. **Update `HANDOFF.md`**: refresh the `Last Updated` ISO-8601 timestamp, `HEAD` commit SHA, live release status, test count, and the `Next Up` checklist.
2. **Prepend to `docs/WORKLOG.md`**: add a new reverse-chronological entry with ISO-8601 timestamp, exact commit SHA(s), tag/release links, verification evidence (exact command + pass count), and key decisions.

## 6. Compound Engineering Conventions

- **Coding Standards (`CODING_STANDARDS.md`)**: Repository defect-class rules drawn from fix history and audits. Read before writing or reviewing code, and update when a change establishes or retires a rule.
- **Code Review Policy (`REVIEW.md`)**: Repository review policy linking `@CODING_STANDARDS.md`. Read before reviewing code, and update when a change establishes or retires a review rule.
- After a solved, verified problem, automatically invoke the `ce-compound` skill with `mode:non-interactive` at the completion checkpoint when the work corrected a wrong belief about how something behaves: an approach that failed, a review finding that exposed a real defect, or an assumption, document, or first diagnosis that turned out wrong. A naming, style, or preference change does not count. Work that went as first planned does not need it. Do not judge whether the lesson deserves a document: `ce-compound` decides whether it qualifies and what holds it (a test, a lint rule, a coding standard, or a learning), and writes nothing when nothing qualifies. Capture at the checkpoint so what it writes can ship in the PR that produced it, and only where the repository treats captured learnings as tracked, committed knowledge.
- Write every report, summary, or handoff to the user through the `ce-noslop` skill. This applies when you are the top-level agent writing to the user, not when you are a subagent reporting to its caller. Do not apply it to code, config, verbatim quotes, or text the user asked to post as written.
