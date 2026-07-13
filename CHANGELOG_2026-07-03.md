# Changelog — 3 de julio de 2026

Resumen de los cambios más importantes implementados el día de hoy en el proyecto **Mouseflow Friction Score**.

---

## 1. Reestructuración en 3 Pasos Claros

Rediseñamos el orquestador principal (`run-pipeline.js`) para estructurar la consola y la ejecución en tres bloques:

- **Paso 1:** Procesamiento de Metadata.
- **Paso 2:** Capturas de video y Análisis Visual con la API de Gemini.
- **Paso 3:** Análisis Consolidado por IA y Exportación a Sheets.

---

## 2. Creación del Script de Consolidación (Paso 3)

Desarrollamos `analyze-consolidated.js` que actúa como el analista de negocio definitivo. Recibe los collages del Paso 2 y la metadata del Paso 1 para armar la sección de **Detalles en español** (¿Qué pasó?, Hipótesis y Recomendación).

**Regla de oro:** Se programó para que nunca califique el regreso a la pantalla de inicio como una mala experiencia o retroceso.

---

## 3. Solución a Bloqueos de Cloudflare (Evasión de Bots)

- **Evitar pantalla en blanco:** Inyectamos en `capture-screenshots.js` la firma de evasión de automatización (`navigator.webdriver = undefined`), un User-Agent real de Windows 10 y resolución de pantalla común.
- **Integración CDP Inteligente:** Modificamos el script para que, al conectarse mediante el puerto de depuración 9222, use tu sesión real de Chrome activa sin pisar tus cookies.
- **Ejecutables auxiliares:** Creamos scripts `.bat` (como `abrir-chrome-depuracion-simple.bat`) para que abras de un solo clic Chrome en modo depuración sin interrumpir tu chat actual de Gemini.

---

## 4. Robustez y Control de Fallos en el Pipeline

Cambiamos el comportamiento de los orquestadores (tanto el diario como el de rangos) para que si las capturas de pantalla llegan a fallar, el pipeline se detenga de inmediato arrojando un error claro, evitando cargar en Google Sheets filas incompletas o sin evidencia visual.

---

## 5. Configuración de Rango y Filtros de Vertical

- Adaptamos `run-pipeline-range.js` para recolectar el **Top de fricción acumulada** y le agregamos la capacidad de filtrar sesiones exclusivas para la vertical de "Ciclistas".
- Actualizamos el archivo de documentación `AGENTS.md` con los nuevos comandos `npm run` y las reglas de negocio consolidadas.

---

## Resultado

El pipeline quedó mucho más estable, inteligente y protegido contra fallos silenciosos.
