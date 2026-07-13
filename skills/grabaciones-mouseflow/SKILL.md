---
name: grabaciones mouseflow
description: Este skill automatiza el pipeline completo de análisis de Mouseflow - desde la extracción de sesiones del día anterior, filtrado por fricción, generación de reporte, y escritura directa a Google Sheets. Se activa cuando el usuario pide "generar reporte de Mouseflow", "subir datos a la tabla", "pipeline completo", o simplemente "correr el skill hasta Google Sheets".
version: 2.0.0
---

# Skill: Pipeline Completo Mouseflow → Google Sheets

Este skill ejecuta todo el flujo de análisis de fricción de Mouseflow y escribe los resultados directamente en la pestaña `Tabla gral` de Google Sheets.

## Cuándo usar este skill

- Cuando necesites el reporte diario de sesiones con fricción en Google Sheets.
- Para automatizar la extracción, filtrado y reporte sin intervención manual.
- Si quieres que los datos sean siempre del día anterior a la ejecución.

## Cómo funciona

1.  **Obtener sesiones:** Consulta la API de Mouseflow para el **día anterior** a la ejecución (fecha dinámica).
2.  **Filtrar por fricción:** Selecciona solo sesiones con alta fricción (Very Unhappy, Unhappy, dead clicks, etc.).
3.  **Generar reporte:** Construye filas con Producto, Plataforma, Tipo de fricción, Detalles, etc.
4.  **Escribir a Google Sheets:** Agrega las filas a la pestaña `Tabla gral`.

## Requisitos previos

- Tener configurado el archivo `.env` con:
    - `MOUSEFLOW_EMAIL`
    - `MOUSEFLOW_API_KEY`
    - `MOUSEFLOW_WEBSITE_ID`
    - `GOOGLE_SHEETS_ID`
    - `GOOGLE_SHEETS_TAB` (ej: `Tabla gral`)
    - `GOOGLE_SERVICE_ACCOUNT_FILE` (ruta al JSON de cuenta de servicio)

## Ejecución

```bash
node skills/grabaciones-mouseflow/scripts/pipeline-completo.js
```

Este comando ejecuta todo el pipeline en secuencia:
- Paso 1: `mouseflow.js` (extracción API del día anterior)
- Paso 2: `filter-friction.js` (filtrado)
- Paso 3: `build-report.js` (generación de reporte)
- Paso 4: `google-sheets.js` (escritura a Sheets)

## Resultados

- Las filas se agregan a la pestaña `Tabla gral` del Google Sheet configurado.
- El reporte usa la fecha del día anterior dinámicamente.
- URL del spreadsheet: `https://docs.google.com/spreadsheets/d/{GOOGLE_SHEETS_ID}/edit`

## Notas

- Si la API devuelve 0 sesiones para el día anterior, el pipeline se detendrá con mensaje informativo.
- El modo `--fast` puede usarse para saltar capturas y análisis visual.
- La fecha es siempre el día anterior al momento de ejecución.
