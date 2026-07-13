$action = New-ScheduledTaskAction -Execute "C:\Users\DianaCruzRosales\Desktop\Proyectos\mouseflow-friction-score\run-pipeline.bat" -WorkingDirectory "C:\Users\DianaCruzRosales\Desktop\Proyectos\mouseflow-friction-score"
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Friday -At 9:00AM
Register-ScheduledTask -TaskName "MouseflowFrictionScorePipeline" -Action $action -Trigger $trigger -Description "Ejecuta el pipeline completo de Mouseflow cada viernes a las 9:00 AM" -Force
Write-Host "✅ Tarea programada 'MouseflowFrictionScorePipeline' registrada correctamente para todos los viernes a las 9:00 AM."
