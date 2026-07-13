---
name: mouseflow friction score
description: Automatiza la curación y re-análisis multimodal (capturas de pantalla y metadatos) de grabaciones de Mouseflow en Google Sheets usando la API de Gemini con terminología técnica oficial y genera un dashboard ejecutivo dinámico con barras de progreso sparkline para el control semanal.
version: 1.0.0
---

# Skill: Mouseflow Friction Score - Curación Multimodal y Dashboard

Este skill automatiza y empaqueta la lógica completa de análisis visual y metadatos con Gemini (usando el modelo estable `gemini-3.1-flash-lite`) y la generación de un dashboard dinámico con barras Sparkline en Google Sheets.

## Cuándo usar este skill

- **Replicabilidad:** Para desplegar este mismo sistema de curación técnica y control visual de avance en una nueva cuenta de Google Sheets o para otro sitio web.
- **Análisis de Usabilidad Técnico:** Para analizar y diagnosticar sesiones con fricción de Mouseflow de forma congruente con el dispositivo (móvil vs. escritorio) e inyectando obligatoriamente los nombres técnicos oficiales de fricción (`dead click`, `mouse out`, `retroceso`, `scroll excesivo`, `rage click`).
- **Dashboard Ejecutivo:** Para generar o actualizar instantáneamente una pestaña de control de avance semanal ("Sesiones resueltas") con barras de progreso dinámicas.

## Requisitos previos

1. **Credenciales de API:**
   - Una API Key de Google Gemini configurada en tu archivo `.env`: `GEMINI_API_KEY`.
   - Un archivo de cuenta de servicio de Google Cloud (`service-account.json`) con accesos de edición al Google Sheet de destino.
2. **Estructura de Google Sheets:**
   - Contener una pestaña llamada `Tabla gral` con las columnas estándar (Fecha, Producto, Plataforma, OS, ..., Revisión, Comentarios).
3. **Configuración de Variables de Entorno (`.env`):**
   ```env
   GOOGLE_SHEETS_ID=tu_id_de_google_sheets
   GOOGLE_SHEETS_TAB=Tabla gral
   GEMINI_API_KEY=tu_api_key_de_gemini
   GEMINI_MODEL=gemini-3.1-flash-lite
   ```

## Cómo funciona

Este skill consta de tres componentes de automatización:

1. **`reanalyze-curation.js` (Solo Metadata):**
   - Realiza un análisis rápido procesando la metadata de las sesiones en un rango de filas de `Tabla gral`.
   - Envia las sesiones a Gemini, forzando la terminología técnica de Mouseflow en minúsculas y asegurando coherencia móvil vs. escritorio.
   - Escribe el resultado en la columna K.
2. **`reanalyze-visual.js` (Visual + Metadata - Multimodal):**
   - Mapea las filas de la hoja con los collages de pantalla capturados en `capturas/` buscando su `sessionId`.
   - Realiza una llamada multimodal a Gemini enviando **los metadatos y la imagen de captura juntos**.
   - Genera diagnósticos de usabilidad altamente detallados basados en la UI de la captura, respetando los términos de fricción de Mouseflow y el entorno del dispositivo.
   - Escribe el diagnóstico visual en la columna K de la fila correspondiente.
3. **`create-dashboard.js` (Dashboard de Métricas):**
   - Recrea la pestaña `"Sesiones resueltas"` con fórmulas de rango abierto (`M74:M`) que se adaptan y actualizan automáticamente cada semana.
   - Genera barras de progreso interactivas con `=SPARKLINE` usando colores representativos del estado (`Nuevo`, `En revison`, `Bloqueo`, `Resuelto`).
   - Aplica un formato corporativo premium al reporte.

## Cómo ejecutarlo

### Paso 1: Generar las capturas visuales (Opcional - Para análisis multimodal)
```bash
node capture-screenshots.js
```

### Paso 2: Ejecutar el análisis y curación técnica
Elige una de las dos opciones según los recursos disponibles:

- **Opción A: Análisis Multimodal (Visual + Metadata - Recomendado):**
  ```bash
  node skills/mouseflow-friction-score/scripts/reanalyze-visual.js --start 95 --end 118
  ```

- **Opción B: Análisis rápido (Solo Metadata):**
  ```bash
  node skills/mouseflow-friction-score/scripts/reanalyze-curation.js --start 95 --end 118
  ```

### Paso 3: Generar o actualizar el Dashboard de Métricas
```bash
node skills/mouseflow-friction-score/scripts/create-dashboard.js
```

---

## Estructura de Archivos
```
skills/mouseflow-friction-score/
├── SKILL.md                          # Guía completa de uso del skill
└── scripts/
    ├── reanalyze-curation.js         # Curación basada únicamente en metadata
    ├── reanalyze-visual.js           # Curación multimodal (Visual + Metadata)
    └── create-dashboard.js           # Generación dinámica del Dashboard visual
```
