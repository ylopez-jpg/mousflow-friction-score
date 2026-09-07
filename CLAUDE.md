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
| `capture-screenshots.js` | Captura con Playwright (default) |
| `capture-agent-browser.js` | Captura con agent-browser (alternativa Vercel) |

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

## Campos de Metadata (Mouseflow)

Notas rápidas sobre qué significa cada campo que extraemos de Mouseflow:

| Campo | Significado | Ejemplo / Nota |
|-------|-------------|----------------|
| `sessionId` | ID único de la sesión | `60c26359...` |
| `recordingUrl` | Link directo al video de la sesión | `app.mouseflow.com/.../play` |
| `date` | Fecha de inicio (YYYY-MM-DD) | Derivado de `startedAt` |
| `startedAt` | Fecha/hora exacta de inicio | `2026-05-08T10:24:07.18-06:00` |
| `lastActivity` | Hora del último movimiento del usuario | Útil para detectar abandono vs. cierre normal |
| `duration` | Tiempo total de la sesión en ms | Incluye tiempo inactivo si la pestaña quedó abierta |
| `engagementTime` | Tiempo real interactuando con la página en ms | Si `duration` es 30s pero `engagementTime` es 5s, el usuario dejó la pestaña abierta y se fue |
| `frictionScore` | Score de fricción 0-100 de Mouseflow | 0 = sin fricción, 80+ = crítico |
| `frictionLabel` | Etiqueta legible del score | none, low, moderate, high, severe, critical |
| `device` | Tipo de dispositivo | Phone, Tablet, Desktop |
| `os` / `osVersion` | Sistema operativo | Android, Android 10 |
| `browser` / `browserVersion` | Navegador | Chrome Mobile, 148.0.0.0 |
| `screenRes` | Resolución de pantalla | 360x800. Móvil pequeño puede indicar UX rota |
| `pagesCount` | Cuántas páginas visitó | 2 |
| `entryUrl` | Primera URL que cargó el usuario | Con UTM si vino de campaña |
| `entryPage` | Solo el path de `entryUrl` | `/` |
| `visitedUrls` | Lista completa de URLs visitadas | Incluye query strings con UTMs |
| `frictionEvents` | Eventos específicos de fricción por página | rage click, dead click, page-friction |
| `tags` | Etiquetas automáticas de Mouseflow | Very Unhappy, Unhappy, friction |
| `country` / `city` / `region` | Ubicación geográfica | MX, Ciudad Nezahualcóyotl |
| `referrer` | URL de la que vino el usuario | `https://www.google.com` |
| `referrerType` | Tipo de tráfico detectado por Mouseflow | Search, Social, Direct, Referral, Paid |
| `variables` | Parámetros de campaña parseados | `{ utm_source: "google", utm_campaign: "Busqueda-de-pago" }` |
| `hasMedia` | ¿Tiene grabación de video? | true / false |
| `mediaUrl` | Alias de `recordingUrl` | Mismo link |

## Reglas para interpretar datos

- **Si `referrerType` es `Search` y `variables.utm_source` es `google`**: El usuario vino de Google Ads orgánico o pago. Revisar `variables.gclid` para confirmar pago.
- **Si `engagementTime` es mucho menor que `duration`**: El usuario abrió la página, se fue, y volvió horas después. No es frustración, es distracción.
- **Si `screenRes` es pequeño (ej: 360x800) y hay `frictionEvents`**: Posible problema de UX en móvil.
- **Si `entryUrl` contiene `utm_campaign=...` pero `referrerType` es `Direct`**: Mouseflow perdió el referrer. El usuario probablemente vino de campaña.

## Conocimiento de Dominio WOOW

El skill `mouseflow-ux-analysis` (workspace `.agents/skills/`) contiene:
- Mapeo de colores de UI a verticales de producto (Rosa = Asistencias, Azul = Autos, etc.)
- Reglas de detección de falsos positivos (testers internos, fraude, ruido pre-registro)
- Guía de tono para el análisis (factual, sin adjetivos dramáticos, tiempos en formato humano)
- Benchmarks de duración y páginas esperadas por producto
- Priorización de etapas del funnel (post-registro primero)

## Campos Adicionales del Reporte Enriquecido

| Campo | Fuente | Descripción |
|-------|--------|-------------|
| `FalsoPositivo` | Gemini (Paso 3) | `null`, `"tester_interno"`, `"fraude"`, o `"pre_registro"` |
| `productoCorregido` | Gemini (Paso 3) | Producto real basado en evidencia visual (puede diferir del campo `Producto` original) |
| `VisualSummaryUrl` | Cloudinary | URL de la miniatura/collage de evidencia visual |
| `Comentario Humano` | Manual | Campo para notas del analista humano |

## Scripts npm

```bash
npm run test:mouseflow        # Consulta y normaliza sesiones de Mouseflow
npm run check:env             # Verifica configuración de variables de entorno
npm run filter:friction       # Filtra sesiones con alta fricción
npm run detect:urls           # Detecta URLs nuevas y agrupa por subdominio
npm run capture:screenshots   # Captura con Playwright
npm run capture:agent-browser # Captura con agent-browser (Vercel)
npm run pipeline              # Pipeline completo (Playwright default)
npm run pipeline -- --use-agent-browser  # Pipeline con agent-browser
npm run pipeline:fast         # Pipeline sin capturas ni Gemini
```
