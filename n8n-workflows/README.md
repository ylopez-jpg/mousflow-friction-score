# Workflows n8n — Mouseflow Friction Score Analyzer

Workflows inteligentes para automatizar el ciclo de análisis UX con Mouseflow, Gemini y Google Sheets.

## Workflows Disponibles

| # | Nombre | Trigger | Descripción |
|---|--------|---------|-------------|
| 1 | **Trigger por Comentarios** | Cada 15 min | Detecta comentarios nuevos en "Tabla gral", re-analiza con Gemini, escribe en "Revisiones", marca como ✅ Revisado |
| 2 | **Pipeline Diario** | Cron 8:00 AM | Ejecuta el pipeline completo del día anterior automáticamente |
| 3 | **Resumen Semanal** | Lunes 9:00 AM | Genera resumen ejecutivo semanal con Gemini y lo envía por email |

## Instalación Rápida

### Opción A: Importar vía API (Recomendada)

```bash
# Importar todos los workflows
node n8n-workflows/setup-n8n-api.js

# Importar solo el Workflow 1
node n8n-workflows/setup-n8n-api.js --only=1

# Importar y activar automáticamente
node n8n-workflows/setup-n8n-api.js --activate

# Listar workflows existentes en n8n
node n8n-workflows/setup-n8n-api.js --list
```

### Opción B: Importar manualmente en n8n

1. Abre tu instancia de n8n
2. Click en **"Add Workflow"** → **"Import from File"**
3. Selecciona el archivo JSON del workflow deseado
4. Configura las credenciales (ver abajo)
5. Activa el workflow

## Configuración Requerida en n8n

### Variables de Entorno

Ve a **Settings → Variables** en tu instancia n8n y agrega:

| Variable | Valor | Requerida por |
|----------|-------|---------------|
| `GOOGLE_SHEETS_ID` | ID de tu Google Sheets | Workflows 1, 3 |
| `GEMINI_API_KEY` | API Key de Gemini | Workflows 1, 3 |
| `NOTIFICATION_EMAIL` | Email para recibir notificaciones | Todos |
| `PROJECT_PATH` | Ruta al proyecto (para ejecutar pipeline) | Workflow 2 |

### Credenciales

Configura estas credenciales en **Settings → Credentials**:

1. **Google Sheets** (OAuth2 o Service Account)
   - Necesario para leer/escribir en el Sheet
   - Usa las mismas credenciales que ya tienes en `service-account.json`

2. **SMTP** (Para notificaciones por email)
   - Servidor SMTP de tu proveedor de email
   - Alternativamente, puedes reemplazar el nodo de email por Slack/Teams

## Flujo del Workflow 1 (Trigger por Comentarios)

```
⏰ Cada 15 min
  ↓
📊 Lee "Tabla gral" completa
  ↓
🔍 Filtra filas con Comentario ≠ vacío y sin ✅ Revisado
  ↓ (si hay pendientes)
🔁 Procesa de a 1 fila
  ↓
🧠 Gemini re-analiza con el feedback humano
  ↓
📝 Escribe análisis revisado en pestaña "Revisiones"
  ↓
✅ Marca la fila como "✅ Revisado" en "Tabla gral"
  ↓
⏳ Espera 2s (rate limit)
  ↓
🔁 Siguiente fila
  ↓ (cuando termina todas)
📧 Envía email con resumen de las revisiones
```

## Notas

- Los workflows usan **detección dinámica de columnas** por nombre de header, igual que `process-comments.js`
- El modelo de Gemini configurado es `gemini-2.5-flash` (cambiar en el nodo HTTP si prefieres otro)
- El rate limit entre llamadas a Gemini es de 2 segundos por fila
- Las notificaciones de email son opcionales — si no configuras SMTP, el workflow funcionará sin ellas
