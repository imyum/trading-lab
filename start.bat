@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
set "VENV_PY=.venv\Scripts\python.exe"
if exist "%VENV_PY%" (
    "%VENV_PY%" -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>&1
    if not errorlevel 1 goto dependencies
)

py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>&1
if errorlevel 1 goto python_path
py -3 -m venv .venv
if errorlevel 1 goto failed
goto dependencies

:python_path
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>&1
if errorlevel 1 (
    echo Python 3.11 or later is required. Install Python and enable Add Python to PATH.
    goto failed
)
python -m venv .venv
if errorlevel 1 goto failed

:dependencies
"%VENV_PY%" -c "import streamlit, pandas, plotly, PIL, jinja2; assert streamlit.__version__ == '1.56.0'" >nul 2>&1
if errorlevel 1 (
    "%VENV_PY%" -m pip install --disable-pip-version-check -r requirements.txt
    if errorlevel 1 goto failed
)
"%VENV_PY%" launch.py
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo.
echo Trading Lab could not start. Check the error above.
popd
pause
exit /b 1
