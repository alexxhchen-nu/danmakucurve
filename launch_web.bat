@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "web\dist\index.html" (
    if exist ".venv\Scripts\python.exe" (
        ".venv\Scripts\python.exe" api.py --open
    ) else (
        python api.py --open
    )
) else (
    if exist ".venv\Scripts\python.exe" (
        ".venv\Scripts\python.exe" app.py
    ) else (
        python app.py
    )
)
pause
