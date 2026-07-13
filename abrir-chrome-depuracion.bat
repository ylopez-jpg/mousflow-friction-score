@echo off
echo Cerrando instancias de Google Chrome activas para evitar conflictos...
taskkill /f /im chrome.exe 2>nul
timeout /t 2 /nobreak >nul

echo Iniciando Google Chrome con depuracion activa en el puerto 9222...
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="C:\Users\DianaCruzRosales\Desktop\Proyectos\mouseflow-friction-score\chrome-profile"

if %errorlevel% neq 0 (
    start "" "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="C:\Users\DianaCruzRosales\Desktop\Proyectos\mouseflow-friction-score\chrome-profile"
)

echo.
echo ======================================================================
echo SE HA ABIERTO CHROME CON DEPURACION EN EL PUERTO 9222.
echo.
echo 1. En la ventana que se abrio, inicia sesion en Mouseflow.
echo 2. NO cierres esa ventana de Chrome.
echo 3. Regresa al chat y escribeme "listo".
echo ======================================================================
echo.
pause
