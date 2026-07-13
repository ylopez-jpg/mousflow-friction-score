@echo off
echo ======================================================================
echo HABILITANDO DEPURACIÓN EN TU CHROME PERSONAL (SESIÓN INICIADA)
echo ======================================================================
echo.
echo Cerrando Google Chrome para aplicar la depuracion...
taskkill /f /im chrome.exe 2>nul
timeout /t 2 /nobreak >nul

echo Iniciando tu Chrome habitual con depuracion activa en puerto 9222...
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222

if %errorlevel% neq 0 (
    start "" "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222
)

echo.
echo.
echo ======================================================================
echo ¡LISTO!
echo Se ha reabierto tu Chrome normal de todos los dias.
echo.
echo 1. Confirma si ya aparece tu sesion de Mouseflow iniciada.
echo    (Si no, entra a https://app.mouseflow.com e inicia sesion).
echo 2. NO cierres esa ventana de Chrome.
echo 3. Regresa al chat y escribeme "listo".
echo ======================================================================
echo.
pause
