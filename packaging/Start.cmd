@echo off
setlocal
pushd "%~dp0"
if not exist "runtime\node.exe" goto incomplete
if not exist "web\index.html" goto incomplete
"runtime\node.exe" "serve.cjs"
if errorlevel 1 pause
popd
exit /b
:incomplete
echo Please extract the entire ZIP before running Start.cmd.
pause
popd
exit /b 1
