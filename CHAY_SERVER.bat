@echo off
chcp 65001 >nul
title Server Giam Sat Nhiet Do Kho Lanh IoT
echo ======================================================
echo   DANG KHOI DONG SERVER GIAM SAT KHO LANH IOT...
echo   Mo trinh duyet tai: http://localhost:3000
echo ======================================================
cd /d "%~dp002-backend-server"
if not exist "node_modules" (
  echo [Lan dau chay] Dang tu dong cai dat thu vien cho Server...
  call npm install
)
start "" "http://localhost:3000"
node --no-warnings server.js
pause
