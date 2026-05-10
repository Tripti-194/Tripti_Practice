@echo off
rem Launch the eRetail test runner GUI (PowerShell)
set SCRIPT_DIR=%~dp0

set PS_CMD=
where powershell >nul 2>&1 && set PS_CMD=powershell
if "%PS_CMD%"=="" where pwsh >nul 2>&1 && set PS_CMD=pwsh
if "%PS_CMD%"=="" (
	if exist "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" (
		set PS_CMD=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe
	)
)
if "%PS_CMD%"=="" (
	echo PowerShell not found. Please install PowerShell or add it to PATH.
	exit /b 1
)

"%PS_CMD%" -NoProfile -ExecutionPolicy Bypass -STA -File "%SCRIPT_DIR%run_test_gui.ps1"
exit /b
