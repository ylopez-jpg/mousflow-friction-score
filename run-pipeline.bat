@echo off
cd /d "C:\Users\DianaCruzRosales\Desktop\Proyectos\mouseflow-friction-score"
echo ========================================= >> pipeline.log
echo Iniciando pipeline: %date% %time% >> pipeline.log
echo ========================================= >> pipeline.log
npm run pipeline >> pipeline.log 2>&1
echo Pipeline finalizado: %date% %time% >> pipeline.log
echo. >> pipeline.log
