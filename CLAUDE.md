# Mouseflow Friction Score Analyzer

## Objetivo

Obtener sesiones de Mouseflow con fricción alta, analizar metadata y/o evidencia visual con Gemini, y guardar un reporte diario en Google Sheets.

## Orden de Trabajo

1. Validar conexión con Mouseflow.
2. Obtener sesiones del día anterior.
3. Filtrar sesiones Unhappy / Very Unhappy.
4. Guardar sesiones filtradas en `last_sessions.json`.
5. Crear análisis metadata-only si Gemini no está configurado.
6. Cuando `GEMINI_API_KEY` exista, usar Gemini para análisis visual o metadata enriquecida.
7. Escribir resultados en Google Sheets.
8. Finalmente automatizar con n8n.

## Reglas

- No mostrar secretos completos en consola.
- No inventar datos.
- Responder y generar reportes en español.
- Si no hay video o screenshot, usar metadata-only.
- Gemini será el motor para análisis visual.
- Claude Code será el orquestador técnico.
- Mouseflow será la fuente de datos.
- Google Sheets será el destino del reporte.

## Columnas Objetivo (Google Sheets)

| Columna | Fuente |
|---------|--------|
| Fecha | `startedAt` de Mouseflow |
| Producto | Derivado del dominio / campaña |
| Plataforma | `device` + `platform` |
| SO | `os` |
| Etapa | Derivada de URLs visitadas |
| # pages | `pagesCount` |
| Tipo de fricción | `frictionEvents[].type` o `tags` |
| Detalles | Enriquecido por Gemini o metadata |
| SessionId | `sessionId` |
| RecordingUrl | `recordingUrl` |
| FrictionScore | `frictionScore` |
| VisualSummary | Análisis Gemini (cuando disponible) |
| Confidence | Confianza del análisis |

## Estructura del Proyecto

| Archivo | Propósito |
|---------|-----------|
| `mouseflow.js` | Punto de entrada: conecta a Mouseflow y obtiene sesiones |
| `normalizeMouseflow.js` | Normaliza la respuesta cruda de Mouseflow |
| `check-env.js` | Verifica que todas las variables de entorno estén configuradas |
| `.env` | Credenciales y configuración (no versionar) |
| `last_sessions.json` | Sesiones filtradas del último día (persistencia local) |

## Variables de Entorno

| Variable | Requerida | Descripción |
|----------|-----------|-------------|
| `MOUSEFLOW_API_URL` | Sí | Endpoint base de Mouseflow |
| `MOUSEFLOW_WEBSITE_ID` | Sí | ID del website en Mouseflow |
| `MOUSEFLOW_EMAIL` | Sí | Email de la cuenta Mouseflow |
| `MOUSEFLOW_API_KEY` | Sí | API Key de Mouseflow |
| `GEMINI_API_KEY` | No* | API Key de Gemini (requerida para análisis visual) |
| `GOOGLE_SHEETS_ID` | Sí | ID del Google Sheets destino |
| `GOOGLE_SHEETS_TAB` | Sí | Nombre de la pestaña |
| `GOOGLE_SERVICE_ACCOUNT_FILE` | Sí | Ruta al JSON de cuenta de servicio de Google |

*Si no está configurada, el análisis será metadata-only.

## Autenticación

- **Mouseflow:** HTTP Basic Auth (email como usuario, API Key como contraseña)
- **Google Sheets:** Cuenta de servicio OAuth 2.0
- **Gemini:** API Key

## Scripts npm

```bash
npm run test:mouseflow    # Consulta y normaliza sesiones de Mouseflow
npm run check:env         # Verifica configuración de variables de entorno
```
