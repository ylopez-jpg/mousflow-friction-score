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

### Paso 5: Fine-Tuning del Modelo (Ciclo de Mejora Continua)
1. `export-training-data.js` lee la pestaña "Revisiones" (pares IA+humano) y "Tabla gral" (filas aprobadas) para generar archivos JSONL de entrenamiento.
2. Los archivos se suben a Google Cloud Storage y se lanza un job de fine-tuning en Vertex AI.
3. El modelo tuneado se integra en `analyze-consolidated.js` vía la variable `TUNED_MODEL_ENDPOINT`.
4. El pipeline soporta fallback automático: si el modelo tuneado no está disponible, usa el modelo base.
5. Ciclo de re-entrenamiento: cada 50-100 nuevas revisiones humanas, re-exportar y re-entrenar.

---

## CRITERIO WOOW v1 — Reglas de Análisis UX (Paso 2 y Paso 3)

El **CRITERIO WOOW** es el estándar de calidad de análisis UX del proyecto. Son las reglas que la IA debe seguir para clasificar correctamente la fricción de los usuarios. Se aplica tanto en el **Paso 2** (`gemini-visual.js`) como en el **Paso 3** (`analyze-consolidated.js`).

Las reglas se construyen iterativamente a partir del feedback de revisores humanos. Cada nueva ronda de comentarios puede agregar reglas al CRITERIO WOOW.

### Reglas Base (1-4)
1. **Regresos al Inicio NO son retroceso**: Volver a `/`, `/clupp`, `home` o `inicio` es navegación natural, NO fricción.
2. **Solo fricción real**: Dead clicks repetitivos, rage clicks, alternancia excesiva en formularios, abandono en campos críticos, o errores visuales/bugs confirmados.
3. **No inventar datos**: Sin evidencia → "No concluyente".
4. **Redacción en Español**: Profesional, técnico, accionable, dirigido a equipo de TI.

### Reglas del Feedback Humano (5-11)
5. **Clicks en `#wregistro` NO son fricción**: Son anclas de navegación al formulario de registro en las landing pages.
6. **Interacciones con dropdowns NO son dead clicks**: Mouseflow los registra mal; son interacciones funcionales.
7. **Iconos de información (?) NO son dead clicks**: Son recursos informativos para resolver dudas antes de comprar.
8. **Navegación exploratoria NO es fricción**: Comparar paquetes, revisar reseñas, consultar precios = exploración natural.
9. **Umbral de 8+ dead clicks**: Menos de 8 intentos en el mismo elemento pueden ser exploración. Más de 8 = fricción real.
10. **Artefactos de Mouseflow ≠ errores del sitio**: Espacios en blanco, iframes no renderizados o carga lenta pueden ser limitaciones de la grabación.
11. **Re-login forzado post-registro SÍ es fricción crítica**: Si el usuario debe re-autenticarse justo después de registrarse o recuperar contraseña.

### Ciclo de Mejora Continua
```
Humanos revisan → Comentarios → Nuevas reglas WOOW → Actualizar prompts → Re-exportar training data → Re-entrenar modelo → IA más precisa
```

### Reglas de Dominio y Operativas
- **Clasificación de Producto por Color**: Rosa = Asistencias, Azul = Autos, Verde = Mascotas. Si las capturas muestran fondo rosa, es Asistencias aunque la URL diga autos. El color visual tiene precedencia sobre la metadata.
- **Filtro de Testers Internos**: Descartar automáticamente sesiones de QA: `/woow-pass/soy-mas`, 5+ carritos idénticos, o alternancia masiva en segundos.
- **Tono Profesional y Factual**: Lenguaje técnico, comparativo y sin adjetivos dramáticos.
- **Enfoque de UX Experto**: El análisis debe dar por sentado que existió el registro, enfocándose en *qué pasó después del registro*, *qué hizo el usuario*, y *por qué abandonó*.
- **Integridad de Datos**: Cruzar estrictamente la metadata con las capturas sin contradecirse. Si no hay capturas, informar explícitamente.
- **Formato de Tiempo Legible**: Siempre formateado como `Xm Ys` (ej: `12m 13s`), nunca en segundos crudos.
- **Auditoría Visual**: Las capturas/collages se guardan en `Downloads/Mouseflow_Capturas_YYYY-MM-DD/`.
- **Idioma del reporte**: Exclusivamente en español.
- **Consistencia**: Las columnas clave (Producto, Plataforma, SO, Etapa, Tipo de Fricción) se calculan de forma estricta.
- **IA como orquestador**: Gemini actúa en el Paso 2 (visual), Paso 3 (consolidado) y Paso 4 (feedback humano).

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
| `analyze-consolidated.js` | Realiza el análisis consolidado cruzando metadata + capturas (soporta modelo tuneado via Vertex AI) |
| `process-comments.js` | Ejecuta el ciclo Human-in-the-Loop re-analizando con feedback y guardando en "Revisiones" |
| `export-training-data.js` | Exporta dataset JSONL de entrenamiento desde Revisiones + Tabla gral |
| `launch-finetuning.js` | Guía interactiva y scripts para subir a GCS y lanzar fine-tuning en Vertex AI |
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
| `GCP_PROJECT_ID` | Solo fine-tuning | ID del proyecto de GCP para Vertex AI |
| `GCS_BUCKET` | Solo fine-tuning | Nombre del bucket de GCS para archivos de entrenamiento |
| `GCP_REGION` | No (default: us-central1) | Región de Vertex AI |
| `TUNED_MODEL_ENDPOINT` | No | Endpoint del modelo fine-tuned (activa uso automático) |
| `TUNING_BASE_MODEL` | No (default: gemini-2.0-flash-lite-001) | Modelo base para fine-tuning |
| `TUNING_DISPLAY_NAME` | No (default: mouseflow-ux-analyzer-v1) | Nombre del modelo tuneado |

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
npm run finetuning:export     # Exporta dataset JSONL (Revisiones + Aprobadas)
npm run finetuning:export:reviews-only  # Exporta solo desde Revisiones
npm run finetuning:check      # Verifica prerequisitos de GCP para fine-tuning
npm run finetuning:upload     # Sube archivos JSONL a GCS
npm run finetuning:launch     # Lanza el job de fine-tuning en Vertex AI
npm run finetuning:guide      # Muestra guía paso a paso del fine-tuning
```

