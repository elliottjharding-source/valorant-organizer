@echo off
if "%ADMIN_KEY%"=="" set /p ADMIN_KEY=Choose an admin key (8+ chars):
node server.js
pause
