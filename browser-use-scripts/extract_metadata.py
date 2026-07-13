"""Extract structured metadata from Mouseflow recordings list via Playwright CDP.

Pre-requisites:
- Chrome running with --remote-debugging-port=9222
  (e.g. via abrir-chrome-depuracion.bat in the project)
- Already logged in to Mouseflow (or will navigate to login)

Usage:
    python extract_metadata.py [--limit N] [--output FILE]
"""
import argparse
import asyncio
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv
from playwright.async_api import async_playwright

# Cargar .env del proyecto
ENV_PATH = Path(
    "C:/Users/DianaCruzRosales/Desktop/Proyectos/mouseflow-friction-score/.env"
)
load_dotenv(ENV_PATH)

CDP_URL = "http://127.0.0.1:9222"


async def perform_login(page, email: str, password: str) -> None:
    """Login multi-step a Mouseflow (email → Next → password → Sign in)."""
    print("   Step 1: email")
    await page.wait_for_selector("#email, input[type='text']", timeout=30000)
    await page.fill("#email", email)
    await page.click('button:has-text("Next")')
    print("   Step 2: password")
    await page.wait_for_selector("input[type='password']", timeout=15000)
    await page.fill("input[type='password']", password)
    try:
        await page.click(
            'button:has-text("Sign in"), button:has-text("Log in")', timeout=5000
        )
    except Exception:
        await page.keyboard.press("Enter")


async def extract_sessions_metadata(page, website_id: str, limit: int) -> list[dict]:
    """Extrae metadata de las primeras N sesiones de la lista de recordings."""
    # Esperar a que cargue la lista
    print(f"   Esperando {limit} filas de sesiones...")
    await page.wait_for_selector(
        "table[data-session-id]", timeout=60000
    )
    try:
        await page.wait_for_load_state("networkidle", timeout=10000)
    except Exception:
        pass
    await asyncio.sleep(2)

    # Extraer metadata via JavaScript
    sessions = await page.evaluate(
        """(limit) => {
            const tables = document.querySelectorAll('table[data-session-id]');
            const out = [];
            for (let i = 0; i < Math.min(limit, tables.length); i++) {
                const t = tables[i];
                const row = t.querySelector('tr');
                if (!row) continue;
                const cells = row.querySelectorAll('td');
                const session = {
                    sessionId: t.getAttribute('data-session-id'),
                    websiteId: t.getAttribute('data-website-id'),
                    created: t.getAttribute('data-created'),
                    playUrl: t.querySelector('a.js-play-button')?.getAttribute('data-play-url') || null,
                };
                // Extraer datos por clase de celda
                for (const c of cells) {
                    const cls = c.className || '';
                    if (cls.includes('data-location')) {
                        session.location = c.textContent.trim().replace(/\\s+/g, ' ');
                    } else if (cls.includes('data-referrer')) {
                        const a = c.querySelector('a');
                        session.referrer = a ? a.textContent.trim() : c.textContent.trim();
                    } else if (cls.includes('data-last-page')) {
                        const a = c.querySelector('a.js-entrypage-link');
                        session.entryPage = a ? a.getAttribute('data-filter') : c.textContent.trim();
                    } else if (cls.includes('data-last-seen')) {
                        session.lastSeen = c.textContent.trim();
                    } else if (cls.includes('data-pages')) {
                        const m = c.textContent.trim().match(/^\\d+/);
                        session.pages = m ? parseInt(m[0]) : null;
                    } else if (cls.includes('data-friction')) {
                        session.friction = c.textContent.trim();
                    } else if (cls.includes('data-duration')) {
                        session.duration = c.textContent.trim();
                    } else if (cls.includes('data-device')) {
                        // Extraer el nombre del device del icon class
                        const icon = c.querySelector('i.icon-device');
                        if (icon) {
                            // puede haber varios 'icon-device--xxx' (browser + os)
                            const matches = icon.className.match(/icon-device--(\\w+)/g) || [];
                            const parts = matches.map(m => m.replace('icon-device--', ''));
                            session.device = parts.join('/');
                            session.browser = parts[0] || null;
                            session.os = parts[1] || null;
                        } else {
                            session.device = c.textContent.trim();
                        }
                    } else if (cls.includes('data-tags')) {
                        // Tags/Variables - parsear key=value pairs
                        const text = c.textContent.trim();
                        const vars = {};
                        // Split por key=value usando regex
                        const regex = /(\\w+)=([^\\s]+(?:\\s+[^=]+?=(?!\\s)\\S+)*?)(?=\\s+\\w+=|$)/g;
                        // Más simple: encontrar todos los key=value con espacios
                        const pairs = text.match(/[\\w-]+=(?:\"[^\"]*\"|[^\\s]+)/g) || [];
                        for (const p of pairs) {
                            const eq = p.indexOf('=');
                            if (eq > 0) {
                                const k = p.slice(0, eq);
                                const v = p.slice(eq + 1).replace(/^"|"$/g, '');
                                if (k && v) vars[k] = v;
                            }
                        }
                        session.variables = vars;
                        session.tagsRaw = text;
                    }
                }
                out.push(session);
            }
            return out;
        }""",
        limit,
    )
    return sessions


async def parse_friction(friction_str: str) -> dict:
    """Parsea el campo friction en score y label."""
    if not friction_str:
        return {"raw": "", "score": None, "label": None}
    # Mouseflow muestra algo como "Low" o "5" o icono
    return {"raw": friction_str, "score": None, "label": friction_str}


def parse_duration_ms(duration_str: str) -> int:
    """Parsea duración (ej. '5.4s', '1m 30s', '2h 15m') a milisegundos."""
    if not duration_str:
        return 0
    s = duration_str.strip().lower()
    total_ms = 0
    # horas
    m = re.search(r"(\d+(?:\.\d+)?)\s*h", s)
    if m:
        total_ms += int(float(m.group(1)) * 3600 * 1000)
    # minutos
    m = re.search(r"(\d+(?:\.\d+)?)\s*m(?!s)", s)
    if m:
        total_ms += int(float(m.group(1)) * 60 * 1000)
    # segundos
    m = re.search(r"(\d+(?:\.\d+)?)\s*s", s)
    if m:
        total_ms += int(float(m.group(1)) * 1000)
    return total_ms


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--limit", type=int, default=10, help="Número de sesiones a extraer"
    )
    parser.add_argument(
        "--output",
        type=str,
        default=None,
        help="Archivo de salida JSON (default: sessions_metadata_<timestamp>.json)",
    )
    args = parser.parse_args()

    email = os.getenv("MOUSEFLOW_EMAIL")
    password = os.getenv("MOUSEFLOW_PASSWORD")
    website_id = os.getenv("MOUSEFLOW_WEBSITE_ID")
    if not all([email, password, website_id]):
        print(
            "❌ MOUSEFLOW_EMAIL/PASSWORD/WEBSITE_ID no encontradas en .env",
            file=sys.stderr,
        )
        return 2

    output_path = (
        Path(args.output)
        if args.output
        else Path(
            f"C:/Users/DianaCruzRosales/.browser-use-env/sessions_metadata_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
        )
    )

    async with async_playwright() as p:
        browser = await p.chromium.connect_over_cdp(CDP_URL)
        print(f"✅ Conectado a Chrome en {CDP_URL}")

        context = browser.contexts[0] if browser.contexts else await browser.new_context()
        page = context.pages[0] if context.pages else await context.new_page()

        recordings_url = (
            f"https://app.mouseflow.com/websites/{website_id}/recordings"
        )
        print(f"\n→ Navegando a {recordings_url}")
        await page.goto(recordings_url, wait_until="domcontentloaded", timeout=60000)
        try:
            await page.wait_for_load_state("networkidle", timeout=10000)
        except Exception:
            pass
        print(f"   URL: {page.url}")

        # Login si redirige
        if "sign-in" in page.url.lower() or "login" in page.url.lower():
            print("⚠️  Redirigido a login, ejecutando login multi-step...")
            await perform_login(page, email, password)
            await page.goto(recordings_url, wait_until="domcontentloaded", timeout=60000)
            try:
                await page.wait_for_load_state("networkidle", timeout=10000)
            except Exception:
                pass

        # Extraer metadata
        print(f"\n→ Extrayendo metadata de las primeras {args.limit} sesiones...")
        sessions = await extract_sessions_metadata(page, website_id, args.limit)
        print(f"   ✅ Extraídas: {len(sessions)} sesiones")

        # Enriquecer cada sesión
        for s in sessions:
            s["durationMs"] = parse_duration_ms(s.get("duration", ""))
            friction = s.get("friction", "")
            s["frictionParsed"] = await parse_friction(friction)
            # URL pública para abrir
            if s.get("sessionId"):
                s["recordingUrl"] = (
                    f"https://app.mouseflow.com/websites/{website_id}/recordings/{s['sessionId']}"
                )
            # Limpiar campos vacíos
            s = {k: v for k, v in s.items() if v not in (None, "", [])}

        # Guardar
        output_path.parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "extractedAt": datetime.now().isoformat(),
                    "websiteId": website_id,
                    "count": len(sessions),
                    "sessions": sessions,
                },
                f,
                indent=2,
                ensure_ascii=False,
            )
        print(f"\n   📁 Guardado en: {output_path}")

        # Mostrar resumen
        print(f"\n=== Resumen de las primeras {len(sessions)} sesiones ===")
        for i, s in enumerate(sessions[: args.limit], 1):
            loc = s.get("location", "?")
            entry = s.get("entryPage", "?")
            dur = s.get("duration", "?")
            device = s.get("device", "?")
            pages = s.get("pages", "?")
            print(
                f"  [{i:2d}] {s.get('sessionId', '?')[:8]}... | {loc[:35]:35} | {entry[:40]:40} | {dur:8} | {device:8} | {pages}p"
            )

        await browser.close()
        return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
