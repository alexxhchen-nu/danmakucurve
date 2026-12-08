# Coding Standards

Code changes in this repository are checked against the rules below during implementation and review.

## Security, Input Validation & Privacy

- Reject XML containing `<!DOCTYPE` or `<!ENTITY` before invoking an XML parser in every XML ingestion path (commits `281db89`, `AGENTS.md`).
- Never persist API keys, tokens, salts, or raw sender IDs into run manifests, exported CSVs, logs, or version control; guard external LLM and endpoint calls against SSRF and strip forbidden hop-by-hop headers (`AGENTS.md`, `docs/WORKLOG.md`).
- Validate user-supplied preset taxonomy or sample selectors against a built-in whitelist (or explicit custom sentinel) instead of constructing filesystem paths; sanitize exported filenames against path traversal and escape spreadsheet formula injection in CSV cells (`AGENTS.md`, `281db89`, `docs/WORKLOG.md`).
- Apply prompt text sanitization and truncation even when optional surrounding context is trimmed empty, and fail safe when batch LLM responses return a mismatched line count (`e448083`).

## Numerical Stability, Data Parsing & Resource Hygiene

- Reject `NaN` and `Inf` values in calibration, distillation, evaluation, and importer boundaries; exclude Python `bool` when validating numeric JSON timestamps; handle YAML `null` fields without turning them into literal `"None"`; tolerate CSV overflow columns and single-object JSON wrappers gracefully (`848d314`, `281db89`).
- Chunk bulk SQLite compound-key lookups below SQLite's bind-parameter limit instead of issuing per-item queries, and normalize omitted taxonomies to the canonical default taxonomy hash so cache entries are shared across backends (`e448083`).
- Release figure, archive, and temporary-directory handles in error paths, and isolate per-item failures during batch runs so one failing video does not abort the entire batch (`848d314`, `e448083`, `281db89`).
- Filter forwarded optional keyword arguments using the target callable's signature rather than catching `TypeError`, which hides real bugs inside the callee (`e448083`).

## Cross-OS, Python Compatibility & Packaging

- Provide Python 3.10-compatible fallbacks for standard-library modules added in Python 3.11+ (such as `tomllib`) to stay compatible with the Python 3.10–3.12 CI matrix (`820e19f`).
- Normalize CRLF to LF before hashing or base64-encoding generated cross-OS artifacts (such as the bundled Colab notebook) so Windows and Linux builds produce identical bytes (`29e2480`, `AGENTS.md`).
- Declare any bundled data or taxonomy directory required for offline CLI/Web execution in package metadata, and keep all bundled samples, docs, and examples strictly non-political (`2a2d704`, `AGENTS.md`).
- Keep structured helper return tuples consistent across module and API boundaries with explicit unpacking and regression tests (`65caf45`).

## Frontend Studio & Static Offline Resilience (`web/`)

- Degrade gracefully on static hosting (such as Cloudflare Pages) using bundled static fallback presets and demo snapshots when no live backend API is reachable (`3226dfb`).
- Keep sticky sidebar layouts independently scrollable on shorter viewports, and composite custom titles and metadata subtitles into exported chart PNGs while excluding interactive-only controls (`1bbd966`, `65793ff`).

## Maintaining This File

A defect class enters `CODING_STANDARDS.md` only when it appeared in a review finding the author fixed, a fix commit, a codebase-wide cleanup, or a solution record, and no automated check already enforces it. State each rule as a timeless condition without naming volatile numbers or symbols, and retire rules once an automated check enforces them or the guarded code is removed.
