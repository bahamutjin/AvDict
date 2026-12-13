@echo off
chcp 65001 >nul
title AvDict
cd /d "%~dp0"
set "PATH=%PATH%;%ProgramFiles%\nodejs"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js가 없습니다. https://nodejs.org 에서 Node.js 22를 설치하세요.
  goto failed
)
if not exist node_modules (
  echo 처음 실행이라 필요한 파일을 받습니다.
  call npm ci --omit=dev
  if errorlevel 1 (
    echo 필요한 파일을 받지 못했습니다. 인터넷 연결을 확인하고 다시 실행하세요.
    goto failed
  )
)
node web\start.js
if errorlevel 1 goto failed
exit /b 0

:failed
echo 아무 키나 누르면 창이 닫힙니다.
pause >nul
exit /b 1
