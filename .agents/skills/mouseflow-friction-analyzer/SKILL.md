---
name: mouseflow-friction-analyzer
description: Guía paso a paso y metodología completa para ejecutar o replicar el pipeline de análisis de fricción UX de Mouseflow con IA (Gemini), Playwright, Google Sheets, Criterio WOOW y Fine-Tuning.
---

# Mouseflow Friction Analyzer — Skill del Pipeline UX

Esta skill documenta la arquitectura, configuración, ejecución paso a paso y reglas de negocio para extraer sesiones con alta fricción de **Mouseflow**, capturar evidencia visual, procesar el análisis de UX con **Gemini**, exportar a **Google Sheets**, procesar feedback humano (Human-in-the-Loop) y realizar **Fine-Tuning** de modelos en Google Cloud Vertex AI.

---

## 🏗️ Arquitectura del Pipeline

El pipeline opera en 5 etapas orquestadas:

```mermaid
graph TD
    A[Mouseflow API] -->|Paso 1: Metadata| B[last_sessions.json / report_rows.json]
    B -->|Paso 2: Playwright| C[Captura Collages / Screenshots]
    C -->|Paso 2: Gemini Visual| D[gemini_visual_analysis.json]
    B -->|Paso 3: Cruce IA + Reglas WOOW| E[analyze-consolidated.js]
    D -->|Paso 3: Cruce IA + Reglas WOOW| E
    E -->|Paso 3: Exportación| F[Google Sheets 'Tabla gral']
    F -->|Paso 4: Feedback Humano| G[process-comments.js]
    G -->|Paso 4: Dictamen IA| H[Pestaña 'Revisiones']
    H -->|Paso 5: Dataset JSONL| I[Vertex AI Fine-Tuning]
    I -->|Paso 5: Modelo Tuneado| E
```

---

## 📋 Prerrequisitos de Sistema y Cuentas

1. **Entorno de Ejecución**:
   * Node.js v18+ y npm instalados.
   * Navegador Chromium para Playwright (`npx playwright install chromium`).
2. **Credenciales de Servicios**:
   * **Mouseflow**: Website ID, Email de usuario y API Key.
   * **Google Gemini**: API Key (`GEMINI_API_KEY`) para análisis visual y consolidado.
   * **Google Cloud Service Account**: Archivo JSON con permisos de edición sobre la hoja de cálculo de Google Sheets destino.
   * **Google Cloud Platform (Opcional para Paso 5)**: Proyecto GCP y Bucket GCS para Fine-Tuning en Vertex AI.

---

## ⚙️ Guía de Configuración Inicial (Setup desde cero)

### 1. Clonar e Instalar Dependencias

```bash
# 1. Instalar librerías del proyecto
npm install

# 2. Instalar binarios del navegador para capturas
npx playwright install chromium
```

### 2. Configuración de Variables de Entorno (`.env`)

Crea un archivo `.env` en la raíz del proyecto con las siguientes variables:

```ini
# --- Mouseflow API ---
MOUSEFLOW_API_URL=https://api-us.mouseflow.com/websites
MOUSEFLOW_WEBSITE_ID=tu_website_id_aqui
MOUSEFLOW_EMAIL=tu_email@ejemplo.com
MOUSEFLOW_API_KEY=tu_mouseflow_api_key

# --- Google Gemini API ---
GEMINI_API_KEY=tu_gemini_api_key

# --- Google Sheets ---
GOOGLE_SHEETS_ID=tu_spreadsheet_id_de_google_sheets
GOOGLE_SHEETS_TAB=Tabla gral
GOOGLE_SERVICE_ACCOUNT_FILE=./service-account.json

# --- Fine-Tuning Vertex AI (Opcional) ---
GCP_PROJECT_ID=tu_proyecto_gcp
GCS_BUCKET=tu_bucket_gcs
GCP_REGION=us-central1
# TUNED_MODEL_ENDPOINT=projects/.../models/... (se activa al completar el fine-tuning)
```

### 3. Verificar Entorno

Ejecuta el script de comprobación para validar que todas las llaves y archivos existen:

```bash
npm run check:env
```

---

## 🚀 Ejecución Paso a Paso del Pipeline

### 🔹 Paso 1: Procesamiento y Filtro de Metadata
Obtiene las grabaciones del día anterior (o fecha seleccionada), filtra únicamente las sesiones `Unhappy` / `Very Unhappy` con fricción real y normaliza los datos.

```bash
npm run step1:metadata
```
* **Archivos generados**:
  * `last_sessions.json`: Sesiones crudas normalizadas.
  * `report_rows.json`: Estructura base de filas del reporte.

---

### 🔹 Paso 2: Capturas Visuales y Análisis con Gemini
Abre Playwright en modo headless, navega a la URL de reproducción de Mouseflow, captura collages en los momentos de fricción y solicita a Gemini un análisis visual del comportamiento del usuario.

```bash
npm run step2:visual
```
* **Salida**: Collages guardados en `Downloads/Mouseflow_Capturas_YYYY-MM-DD/` y resultados en `gemini_visual_analysis.json`.

---

### 🔹 Paso 3: Análisis Consolidado (IA) y Exportación a Sheets
Cruza la metadata del Paso 1 con el análisis visual del Paso 2, aplica el **CRITERIO WOOW v1** para eliminar falsos positivos y sube las filas enriquecidas directamente a Google Sheets.

```bash
npm run step3:analysis
```
* **Archivos generados**: `report_rows_enriched.json`.
* **Destino**: Pestaña principal de Google Sheets (`Tabla gral`).

---

### ⚡ Ejecución Completa en un solo comando
Para ejecutar los 3 pasos anteriores automáticamente:

```bash
# Pipeline completo estándar:
npm run pipeline

# Pipeline rápido (solo metadata y reglas sin IA/capturas):
npm run pipeline:fast
```

---

### 🔹 Paso 4: Feedback Humano y Re-análisis (Human-in-the-Loop)
Cuando los analistas de negocio o UX colocan observaciones en la columna "Comentarios" de la `Tabla gral` en Google Sheets:

```bash
npm run step4:comments
```
* **¿Qué hace?**:
  1. Detecta dinámicamente columnas por nombre.
  2. Gemini analiza la metadata original junto al comentario humano.
  3. Genera un dictamen conciso (máx. 150 palabras).
  4. Exporta el resultado a la pestaña `Revisiones` y marca la fila original como `✅ Revisado`.

---

### 🔹 Paso 5: Fine-Tuning Continuo (Vertex AI)
Permite entrenar un modelo personalizado de Gemini para que replique exactamente el criterio de los revisores humanos.

```bash
# 1. Exportar dataset de entrenamiento desde Sheets (Revisiones + Aprobadas)
npm run finetuning:export

# 2. Verificar estado y prerequisitos en GCP
npm run finetuning:check

# 3. Subir archivos JSONL a Google Cloud Storage
npm run finetuning:upload

# 4. Lanzar job de fine-tuning en Vertex AI
npm run finetuning:launch
```

---

## 🧠 CRITERIO WOOW v1 — Estándar de Clasificación UX

Al analizar sesiones (tanto en Paso 2, Paso 3 o Paso 4), la IA debe seguir estrictamente estas reglas:

1. **Regresos al Inicio NO son retroceso**: Volver a `/`, `/clupp`, `home` o `inicio` es navegación natural.
2. **Fricción Real vs. Exploración**:
   * Dead clicks repetitivos (>8 clics en el mismo elemento), rage clicks o bloqueos de formulario = **Fricción real**.
   * Menos de 8 clics en botones informativos, acordiones o cambio de pestañas = **Exploración natural**.
3. **Clicks en `#wregistro` NO son fricción**: Son enlaces de salto al formulario de registro en landings.
4. **Interacciones con dropdowns e iconos `(?)` NO son dead clicks**: Mouseflow suele registrar clics funcionales como eventos muertos erróneos.
5. **Artefactos de Mouseflow ≠ Bugs del Sitio**: Pantallas blancas transitorias o iframes no cargados en la grabación son limitaciones de captura de Mouseflow, no fallas del sitio.
6. **Re-login forzado post-registro SÍ es fricción crítica**: Si el sitio obliga a iniciar sesión inmediatamente tras registrarse o recuperar contraseña.
7. **Formato de Tiempos**: Siempre expresar tiempos en formato legible `Xm Ys` (ej: `4m 12s`), nunca en segundos numéricos brutos.
8. **Sin Evidencia → "No concluyente"**: Jamás inventar razones de abandono si no hay datos en metadata ni capturas.

---

## 🛠️ Diagnóstico de Errores Comunes (Troubleshooting)

| Error / Síntoma | Causa Probable | Solución |
|-----------------|----------------|----------|
| `401 Unauthorized` en Mouseflow | API Key o Email incorrectos en `.env` | Revisar credenciales en Mouseflow Settings > Integrations > API. |
| `Cannot find module './service-account.json'` | Archivo de credenciales de Google faltante | Descargar llave JSON de la cuenta de servicio y colocarla en la raíz con el nombre configurado en `.env`. |
| `PERMISSION_DENIED: The caller does not have permission` en Sheets | La cuenta de servicio no tiene acceso al Spreadsheet | Compartir el Google Sheet con el correo de la cuenta de servicio (`...gserviceaccount.com`) con rol de **Editor**. |
| Playwright Timeout al capturar sesiones | Carga lenta de la grabación o red inestable | Aumentar el timeout en `capture-screenshots.js` o verificar que la sesión tenga `hasMedia: true`. |
| Cuota de Gemini excedida (`429 Too Many Requests`) | Rate limit del API key de Gemini | Esperar el restablecimiento del bucket de tokens o usar una llave con billing habilitado en Google AI Studio. |
