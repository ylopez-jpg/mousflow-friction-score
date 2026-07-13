# Browser-Use Scripts para Mouseflow Friction Score

Conjunto de scripts Python y JavaScript que usan **browser-use** y la API de
Mouseflow para extraer sesiones, navegar al reproductor, capturar screenshots
y enviarlos a Google Sheets.

## Prerrequisitos

### 1. Python 3.12 instalado vía uv

```bash
# Instalar uv (si no lo tienes)
curl -LsSf https://astral.sh/uv/install.sh | sh

# Crear venv
uv venv .venv --python 3.12
source .venv/Scripts/activate   # Windows Git Bash
# o: .venv\Scripts\activate     # Windows cmd

# Instalar dependencias
uv pip install browser-use python-dotenv playwright
playwright install chromium
```

### 2. Chrome con debug port abierto

Usa uno de los scripts `.bat` en la raíz del proyecto:

```cmd
abrir-chrome-depuracion.bat
```

Esto abre Chrome con `--remote-debugging-port=9222`.

### 3. Variables de entorno en `.env`

```env
MOUSEFLOW_API_URL=https://api-us.mouseflow.com/
MOUSEFLOW_WEBSITE_ID=tu-website-id
MOUSEFLOW_EMAIL=tu-email
MOUSEFLOW_API_KEY=tu-api-key
GEMINI_API_KEY=...        # opcional, para análisis visual
GOOGLE_SHEETS_ID=...
GOOGLE_SHEETS_TAB=Tabla gral
GOOGLE_SERVICE_ACCOUNT_FILE=./service-account.json
```

## Flujo de uso

### Paso 1 — Iniciar Chrome con debug

```cmd
abrir-chrome-depuracion.bat
```

Inicia sesión manualmente en Mouseflow en la ventana de Chrome.

### Paso 2 — Extraer metadata de la API de Mouseflow

```bash
node extract_week_sessions.js --start-date 2026-07-06 --end-date 2026-07-10 --per-day 3
```

Genera: `sessions_week_api.json` con 3 sesiones por día (15 totales).

### Paso 3 — Capturar screenshots del reproductor

```bash
.venv/Scripts/python capture_week_screenshots.py
```

Navega automáticamente a cada sesión en Mouseflow y captura el iframe del reproductor.

Genera: `capturas_semana_julio/captures_index.json` + 15 PNGs.

### Paso 4 — Subir a Google Sheets (pestaña "Pruebas")

```bash
node upload_to_sheets.mjs
```

Inserta las 15 filas con headers de Tabla gral + columna M con imágenes
incrustadas como `=IMAGE("data:image/png;base64,...")`.

### Utilidades de corrección

```bash
# Restaurar headers correctos de Tabla gral en fila 13
node fix_sheets.mjs

# Reintentar subida de imágenes (en caso de error)
node fix_images.mjs
```

## Descripción de cada script

| Script | Tipo | Función |
|--------|------|---------|
| `extract_week_sessions.js` | Node.js | Llama a la API REST de Mouseflow con rango de fechas y `limit=3` por día. Más rápido y confiable que navegar con browser-use. |
| `extract_week_dates.py` | Python | Alternativa con browser-use que navega al datepicker y hace click en cada día. Útil si la API no está disponible. |
| `extract_metadata.py` | Python | Extrae metadata de las primeras N sesiones desde el DOM de la lista de Mouseflow. |
| `extract_session_details.py` | Python | Navega a cada sesión, extrae el contenido del iframe del reproductor y detecta palabras de fricción. |
| `capture_week_screenshots.py` | Python | Toma screenshots del iframe de cada sesión. |
| `capture_friction_screenshots.py` | Python | Versión genérica para screenshots de sesiones con fricción alta. |
| `bridge_to_node.py` | Python | Convierte el output de browser-use al formato que espera `build-report.js` del pipeline Node.js. |
| `upload_to_sheets.mjs` | Node.js | Sube metadata + imágenes inline (base64) a Google Sheets. |
| `fix_sheets.mjs` | Node.js | Solo restaura los headers correctos de Tabla gral. |
| `fix_images.mjs` | Node.js | Reintenta la subida de imágenes (base64 inline). |

## Limitaciones conocidas

- **Service Account Drive quota**: las cuentas de servicio no pueden subir
  archivos directamente a Drive. Las imágenes se incrustan como base64 en
  fórmulas `=IMAGE()` en Sheets. Para muchos archivos, considera subir a una
  **Shared Drive** o usar **OAuth** con tu cuenta personal.

- **OPENSSL_Uplink bug** (Python 3.12 + uv + cryptography 49+): afecta llamadas
  HTTPS desde Python. Workaround: usar **Python 3.14 de python.org** o ejecutar
  en **WSL**.

- **Rango de fechas API**: Mouseflow acepta `fromDate` y `toDate` pero
  `toDate` es exclusivo. Para incluir el 10 de julio, usar `toDate=2026-07-11`.

## Output esperado

```
browser-use-scripts/
├── capturas_semana_julio/
│   ├── 2026-07-06_01_culiacan_*.png
│   ├── 2026-07-06_02_aguascalientes_*.png
│   ├── ...
│   └── captures_index.json
├── sessions_week_api.json
├── capturas_semana_julio/
└── upload_to_sheets.mjs
```

## Licencia

Privado — uso interno del equipo de Mouseflow Friction Score.
