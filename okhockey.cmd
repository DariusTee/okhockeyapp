@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\local\windows.ps1" %*
exit /b %ERRORLEVEL%
