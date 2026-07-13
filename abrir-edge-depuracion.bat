@echo off
echo ======================================================================
echo INICIANDO MICROSOFT EDGE EN MODO DEPURACION (PUERTO 9222)
echo ======================================================================
echo.
echo Cerrando instancias previas de Microsoft Edge para evitar conflictos...
taskkill /f /im msedge.exe 2>nul
timeout /t 2 /nobreak >nul

echo Iniciando Microsoft Edge con depuracion activa...
start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --remote-debugging-port=9222 --user-data-dir="C:\Users\DianaCruzRosales\Desktop\Proyectos\mouseflow-friction-score\edge-profile" "https://us.mouseflow.com/login"

echo.
echo ======================================================================
echo ¡LISTO!
echo Se ha abierto una ventana de Microsoft Edge de depuracion.
echo.
echo 1. Inicia sesion en Mouseflow en esa ventana de Edge.
echo 2. NO cierres esa ventana de Edge.
echo 3. Regresa al chat y escribeme "listo".
echo ======================================================================
echo.
pause
