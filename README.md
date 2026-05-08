# Mouseflow UX Analyzer

Proyecto para extraer, normalizar y exportar datos de sesiones de Mouseflow a Google Sheets.

## Variables de Entorno (.env)

| Variable | Descripción |
|----------|-------------|
| `MOUSEFLOW_API_URL` | Endpoint base de Mouseflow (`https://api-us.mouseflow.com/`) |
| `MOUSEFLOW_WEBSITE_ID` | ID del website en Mouseflow |
| `MOUSEFLOW_EMAIL` | Email de la cuenta Mouseflow |
| `MOUSEFLOW_API_KEY` | API Key de Mouseflow |
| `GOOGLE_SHEETS_ID` | ID del Google Sheets destino |
| `GOOGLE_SHEETS_TAB` | Nombre de la pestaña (ej. `reporte_diario`) |
| `GOOGLE_SERVICE_ACCOUNT_FILE` | Ruta al archivo de cuenta de servicio JSON |

## Autenticación Mouseflow

HTTP Basic Auth: email como usuario, API Key como contraseña.

## Scripts

```bash
npm run test:mouseflow    # Consulta y normaliza sesiones del día anterior
```

## Estructura

| Archivo | Propósito |
|---------|-----------|
| `mouseflow.js` | Punto de entrada: conecta a Mouseflow y obtiene sesiones |
| `normalizeMouseflow.js` | Normaliza la respuesta cruda a formato limpio |

## Salida Normalizada

Cada sesión se transforma a un objeto con los campos:

- `sessionId`
- `recordingUrl`
- `frictionScore` / `frictionLabel`
- `device` / `platform` / `os` / `browser`
- `pagesCount` / `visitedUrls`
- `frictionEvents` / `tags`
- `duration` / `startedAt`
- `country` / `referrer`
- `hasMedia` / `mediaUrl`
- `raw` (datos originales)
