@echo off
setlocal
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 (
    set "PYTHON=py -3"
) else (
    where python >nul 2>nul
    if errorlevel 1 (
        echo [ERROR] Python 3 was not found.
        echo Install Python 3 from https://www.python.org/downloads/windows/
        echo During installation, enable "Add Python to PATH".
        pause
        exit /b 1
    )
    set "PYTHON=python"
)

if not exist ".venv\Scripts\python.exe" (
    echo [INFO] Creating Python virtual environment...
    %PYTHON% -m venv .venv
    if errorlevel 1 goto :failed
)

echo [INFO] Checking Python dependencies...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto :failed

echo.
echo [INFO] Starting J-Link RTT WebSocket bridge...
echo [INFO] Keep this window open while using the web console.
echo [INFO] Open jlink_rtt_command_console.html in your browser.
echo.
".venv\Scripts\python.exe" server.py
if errorlevel 1 goto :failed
exit /b 0

:failed
echo.
echo [ERROR] Startup failed. Check the messages above.
pause
exit /b 1
