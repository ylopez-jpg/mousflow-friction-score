@echo off
echo Iniciando Google Chrome en modo depuracion...
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="C:\temp\chrome-debug" "https://us.mouseflow.com/login"
echo Listo. Revisa si ya se abrio la ventana en tu pantalla.
pause
