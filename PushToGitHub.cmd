@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "repo=https://github.com/mayank-shriv/uploadLove.git"
set "files=.gitignore .env.example README.md package.json server.js server.test.js public/app.js public/index.html public/scene.svg public/style.css"
echo Checking the ten reviewed files...
git hash-object --no-filters ".gitignore" | findstr /b /l "d12e863b151f7ef601d2fd769d897305fd37f98b" >nul || goto changed
git hash-object --no-filters ".env.example" | findstr /b /l "3f5c97a9ac01661a3e4d3fdbb900259b99feb1b3" >nul || goto changed
git hash-object --no-filters "README.md" | findstr /b /l "c8ba0dbe4c40988465989fde33f10c3aa59355dc" >nul || goto changed
git hash-object --no-filters "package.json" | findstr /b /l "425ff194047a4a3aa2fd9a2c1abdb389ef81b9af" >nul || goto changed
git hash-object --no-filters "server.js" | findstr /b /l "84cc1d634a370d4c0668b8329392139ba91cd011" >nul || goto changed
git hash-object --no-filters "server.test.js" | findstr /b /l "1abfa9b39739df0bc733d0cf5a8044414ee4d71e" >nul || goto changed
git hash-object --no-filters "public/app.js" | findstr /b /l "78652ea3c3e7bfcc607fe9dfab789d495eb13fd3" >nul || goto changed
git hash-object --no-filters "public/index.html" | findstr /b /l "4d838c9a90ef0be7ef7871033866f0371000fa68" >nul || goto changed
git hash-object --no-filters "public/scene.svg" | findstr /b /l "6c997359fe681b7e3056844e937ee0cb57036f76" >nul || goto changed
git hash-object --no-filters "public/style.css" | findstr /b /l "2467d5a584ca89178a657e21f5ade33274f2ab16" >nul || goto changed
if /i "%~1"=="--check" exit /b 0
git ls-remote "%repo%" HEAD || goto failed
if not exist .git git init -b main
if not exist .git goto failed
git remote get-url origin >nul 2>&1
if errorlevel 1 git remote add origin "%repo%"
set "target="& for /f "delims=" %%U in ('git remote get-url --push origin') do set "target=%%U"
if not "%target%"=="%repo%" goto failed
for /f %%B in ('git symbolic-ref --short HEAD') do if not "%%B"=="main" goto failed
git rev-parse --verify HEAD >nul 2>&1
if not errorlevel 1 goto verify
git -c core.autocrlf=false add -- %files% || goto failed
git -c core.autocrlf=false commit --only -m "Build Framebox photo uploads with captions and MongoDB" -- %files% || goto failed
:verify
git rev-parse --verify HEAD~1 >nul 2>&1
if not errorlevel 1 goto changed
for /f %%N in ('git ls-tree -r --name-only HEAD ^| find /c /v ""') do if not "%%N"=="10" goto changed
git rev-parse "HEAD:.gitignore" | findstr /b /l "d12e863b151f7ef601d2fd769d897305fd37f98b" >nul || goto changed
git rev-parse "HEAD:.env.example" | findstr /b /l "3f5c97a9ac01661a3e4d3fdbb900259b99feb1b3" >nul || goto changed
git rev-parse "HEAD:README.md" | findstr /b /l "c8ba0dbe4c40988465989fde33f10c3aa59355dc" >nul || goto changed
git rev-parse "HEAD:package.json" | findstr /b /l "425ff194047a4a3aa2fd9a2c1abdb389ef81b9af" >nul || goto changed
git rev-parse "HEAD:server.js" | findstr /b /l "84cc1d634a370d4c0668b8329392139ba91cd011" >nul || goto changed
git rev-parse "HEAD:server.test.js" | findstr /b /l "1abfa9b39739df0bc733d0cf5a8044414ee4d71e" >nul || goto changed
git rev-parse "HEAD:public/app.js" | findstr /b /l "78652ea3c3e7bfcc607fe9dfab789d495eb13fd3" >nul || goto changed
git rev-parse "HEAD:public/index.html" | findstr /b /l "4d838c9a90ef0be7ef7871033866f0371000fa68" >nul || goto changed
git rev-parse "HEAD:public/scene.svg" | findstr /b /l "6c997359fe681b7e3056844e937ee0cb57036f76" >nul || goto changed
git rev-parse "HEAD:public/style.css" | findstr /b /l "2467d5a584ca89178a657e21f5ade33274f2ab16" >nul || goto changed
git push -u origin main || goto failed
for /f %%H in ('git rev-parse HEAD') do set "localsha=%%H"
git ls-remote origin refs/heads/main | findstr /b /c:"%localsha%" >nul || goto failed
echo Verified main on GitHub at %localsha%.
pause
exit /b 0
:changed
echo Files or history differ from the reviewed project. Stopping before push.
:failed
echo Push not confirmed. Check the Git messages above.
pause
exit /b 1
