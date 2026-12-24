@echo off
setlocal EnableExtensions
rem Diaries Editor regression: all unit tests (Vitest) and the build.
rem Run from CMD, or invoke using cmd.exe /c from Cygwin.

pushd "%~dp0..\.." || (
  echo FAIL: Cannot open diaries-editor directory.
  exit /b 1
)

echo.
echo Diaries Editor regression checks
echo Working directory: %CD%
echo.

where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo FAIL: npm.cmd was not found on PATH.
  popd
  exit /b 1
)
if not exist "node_modules\" (
  echo FAIL: node_modules missing. Run npm ci in diaries-editor first.
  popd
  exit /b 1
)

rem 0100-CHG: Vitest in Node + jsdom (no browser); vitest-quiet.config.mts shows console output only from failing tests.
echo === Unit tests - Vitest, single run ===
call npm.cmd test -- --watch=false --runner-config=vitest-quiet.config.mts
if errorlevel 1 (
  echo.
  echo FAIL: unit tests.
  popd
  exit /b 1
)
echo PASS: unit tests

echo.
echo === Angular build ===
call npm.cmd run build
if errorlevel 1 (
  echo.
  echo FAIL: Angular build.
  popd
  exit /b 1
)
echo PASS: Angular build

echo.
echo PASS: All Diaries Editor regression checks
popd
exit /b 0
