@echo off
setlocal
cd /d "%~dp0"
set "PYTHON=python"
if exist "D:\ProgramData\anaconda3\python.exe" set "PYTHON=D:\ProgramData\anaconda3\python.exe"
if exist ".venv\Scripts\python.exe" set "PYTHON=.venv\Scripts\python.exe"
"%PYTHON%" server.py --open
if errorlevel 1 pause

