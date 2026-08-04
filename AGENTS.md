# Mouseflow Friction Score Analyzer

## Objetivo

Obtener sesiones de Mouseflow con fricción alta, analizar metadata y evidencia visual con Gemini, consolidar el análisis aplicando reglas de negocio mediante IA y guardar un reporte diario en Google Sheets.

## Estructura del Pipeline (3 Pasos Claros)

El proyecto funciona en base a tres pasos principales orquestados:

### Paso 1: Procesamiento de Metadata
1. Conectar con Mouseflow y obtener sesiones del día anterior (u otra fecha seleccionada).
2. Filtrar únicamente las sesiones Unhappy / Very Unhappy con fricción significativa.
3. Normalizar la respuesta cruda de Mouseflow y guardarla localmente en `last_sessions.json`.
4. Generar el reporte inicial de metadatos en `report_rows.json`.

### Paso 2: Capturas y Análisis Visual (Gemini)
1. Levantar un navegador automatizado (Playwright o agent-browser) para capturar capturas de pantalla de la reproducción del video en puntos de fricción.
2. Enviar las capturas de pantalla junto con el contexto del usuario a la API de Gemini para obtener un análisis visual del problema de UX.

### Paso 3: Análisis Consolidado (IA) y Exportación
1. Cruzar la metadata y las capturas de pantalla para realizar un análisis de negocio final consolidado por la IA.
2. Aplicar reglas de negocio avanzadas para evitar falsos positivos y refinar los campos del reporte.
3. Exportar el reporte enriquecido final (`report_rows_enriched.json`) directamente a Google Sheets.

### Paso 4: Feedback Humano y Re-análisis (Human-in-the-Loop)
1. Los revisores humanos leen el análisis en "Tabla gral" y dejan sus observaciones en la columna "Comentarios".
2. Al ejecutar el `Paso 4`, el sistema detecta filas con comentarios nuevos usando detección dinámica de columnas (por nombres de encabezado, no por índices).
3. Gemini lee la metadata original, el comentario del humano, y genera un dictamen experto y conciso (máx. 150 palabras).
4. El resultado se exporta a la pestaña "Revisiones", marcando la fila original como "✅ Revisado" en la columna "Estado".

---

## Reglas de Negocio del Análisis Inteligente (Paso 3)

- **Ignorar Regresos al Inicio**: Si el usuario vuelve a la pantalla de inicio (ej: `/`, `/clupp`, o URLs marcadas como "home" o "inicio"), **bajo ninguna circunstancia** se debe calificar como "Retroceso" ni como "mala experiencia de usuario". Es un comportamiento de navegación esperado.
- **Enfoque de UX Experto**: El análisis debe dar por sentado que existió el registro, enfocándose en *qué pasó después del registro*, *qué hizo el usuario*, y *por qué abandonó*, describiéndolo desde la perspectiva de un experto UX para sugerir mejoras reales.
- **Integridad de Datos**: Cruzar estrictamente la metadata con las capturas sin contradecirse. Si no hay capturas, informar explícitamente en el reporte. No inventar secretos ni datos.
- **Formato de Tiempo Legible**: El "Tiempo real" y cualquier mención de duración en los textos de análisis debe estar siempre formateado como `Xm Ys` (ej: `12m 13s`), nunca en segundos crudos.
- **Auditoría Visual a la Mano**: Las capturas/collages generados en el Paso 2 se deben guardar automáticamente en una subcarpeta fechada dentro de la carpeta local de "Descargas" del usuario (ej: `Downloads/Mouseflow_Capturas_YYYY-MM-DD/MF_collage_xxxxx.png`) usando los últimos 5 caracteres del Session ID.
- **Idioma del reporte**: Responder y generar reportes exclusivamente en español.
- **Consistencia**: Las columnas clave de negocio (Producto, Plataforma, SO, Etapa, Tipo de Fricción) se calculan y consolidan de forma estricta para evitar discrepancias.
- **IA como orquestador**: Gemini (u otro LLM configurado) actúa en el Paso 3 para sintetizar el veredicto final y en el Paso 4 para incorporar el feedback humano.

## Estructura del Proyecto

| Archivo | Propósito |
|---------|-----------|
| `mouseflow.js` | Conecta a Mouseflow y obtiene sesiones del día |
| `normalizeMouseflow.js` | Normaliza la respuesta cruda de Mouseflow |
| `check-env.js` | Verifica que todas las variables de entorno estén configuradas |
| `filter-friction.js` | Filtra sesiones con alta fricción y las persiste |
| `build-report.js` | Construye el reporte de metadata base y formatea los tiempos |
| `capture-screenshots.js` | Captura con Playwright y guarda collages en `Downloads` |
| `capture-agent-browser.js` | Captura con agent-browser (alternativa Vercel) |
| `gemini-visual.js` | Analiza capturas individualmente con la API de Gemini |
| `analyze-consolidated.js` | Realiza el análisis consolidado cruzando metadata + capturas |
| `process-comments.js` | **[NUEVO]** Ejecuta el ciclo Human-in-the-Loop re-analizando con feedback y guardando en "Revisiones" |
| `google-sheets.js` | Sube los resultados finales a Google Sheets |
| `.env` | Credenciales y configuración (no versionar) |

## Variables de Entorno

| Variable | Requerida | Descripción |
|----------|-----------|-------------|
| `MOUSEFLOW_API_URL` | Sí | Endpoint base de Mouseflow |
| `MOUSEFLOW_WEBSITE_ID` | Sí | ID del website en Mouseflow |
| `MOUSEFLOW_EMAIL` | Sí | Email de la cuenta Mouseflow |
| `MOUSEFLOW_API_KEY` | Sí | API Key de Mouseflow |
| `GEMINI_API_KEY` | Sí | API Key de Gemini (requerida para análisis visual y consolidado) |
| `GOOGLE_SHEETS_ID` | Sí | ID del Google Sheets destino |
| `GOOGLE_SHEETS_TAB` | Sí | Nombre de la pestaña |
| `GOOGLE_SERVICE_ACCOUNT_FILE` | Sí | Ruta al JSON de cuenta de servicio de Google |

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

## Scripts npm

```bash
npm run check:env             # Verifica configuración de variables de entorno
npm run pipeline              # Pipeline completo de 3 pasos (Playwright + Gemini)
npm run pipeline:fast         # Pipeline en modo rápido (solo Paso 1 y Paso 3 sin IA)
npm run step1:metadata        # Ejecuta solo el Paso 1: Procesamiento de Metadata
npm run step2:visual          # Ejecuta solo el Paso 2: Captura y Análisis Visual (Gemini)
npm run step3:analysis        # Ejecuta solo el Paso 3: Análisis Consolidado y subida a Sheets
npm run step4:comments        # Ejecuta el Paso 4: Ciclo Human-in-the-Loop de re-análisis
```

