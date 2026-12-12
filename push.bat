@echo off
rem Deploy: commit changed files and push to GitHub (Cloudflare Pages deploys main in 1-2 min)
cd /d "%~dp0"
echo.
echo [Changed files]
git status --short
echo.
set "MSG="
set /p MSG=Commit message (Enter = update): 
if "%MSG%"=="" set "MSG=update"
git commit -am "%MSG%"
git push origin main
echo.
if errorlevel 1 (echo *** PUSH FAILED - see message above ***) else (echo DONE - site updates in 1-2 minutes)
pause
