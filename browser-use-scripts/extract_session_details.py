"""Navega a cada sesión individual y extrae metadata + contenido del replay iframe.

Para cada sesión:
1. Lee la metadata de la lista (vía extract_metadata o reprocesa aquí)
2. Abre la página de playback de la sesión
3. Extrae el contenido del iframe render-iframe
4. Calcula métricas adicionales (palabras clave de fricción, etc.)
5. Guarda todo en un JSON consolidado

Usage:
    python extract_session_details.py [--limit N] [--output FILE]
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

ENV_PATH = Path(
    "C:/Users/DianaCruzRosales/Desktop/Proyectos/mouseflow-friction-score/.env"
)
load_dotenv(ENV_PATH)

CDP_URL = "http://127.0.0.1:9222"

# Palabras clave que indican fricción/usuario frustrado
FRICTION_KEYWORDS = [
    "error", "errror", "erro", "fail", "falla",
    "404", "500", "no encontrado", "no se pudo",
    "intenta de nuevo", "vuelve a intentar", "reintentar",
    "obligatorio", "requerido", "required",
    "invalid", "inválido", "no válido",
    "session expired", "sesión expirada", "sesión ha expirado",
    "connection lost", "conexión perdida",
    "por favor completa", "complete all",
    "this field is", "este campo es",
    "something went wrong", "algo salió mal",
    "oops", "uy",
]


async def perform_login(page, email: str, password: str) -> None:
    """Login multi-step a Mouseflow."""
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


async def extract_sessions_from_list(page, limit: int) -> list[dict]:
    """Extrae la lista de sesiones de la página principal."""
    await page.wait_for_selector("table[data-session-id]", timeout=60000)
    try:
        await page.wait_for_load_state("networkidle", timeout=10000)
    except Exception:
        pass
    await asyncio.sleep(2)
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
                        const icon = c.querySelector('i.icon-device');
                        if (icon) {
                            const matches = icon.className.match(/icon-device--(\\w+)/g) || [];
                            const parts = matches.map(m => m.replace('icon-device--', ''));
                            session.device = parts.join('/');
                            session.browser = parts[0] || null;
                            session.os = parts[1] || null;
                        } else {
                            session.device = c.textContent.trim();
                        }
                    }
                }
                out.push(session);
            }
            return out;
        }""",
        limit,
    )
    return sessions


async def extract_session_details(page, session: dict) -> dict:
    """Abre la página de playback de una sesión y extrae el contenido del iframe."""
    play_url = session.get("playUrl")
    if not play_url:
        return {**session, "error": "no playUrl"}

    full_url = f"https://app.mouseflow.com{play_url}"
    print(f"   → Abriendo playback: {session['sessionId'][:8]}...")
    try:
        await page.goto(full_url, wait_until="domcontentloaded", timeout=60000)
        try:
            await page.wait_for_load_state("networkidle", timeout=8000)
        except Exception:
            pass
        # Esperar a que el iframe tenga contenido (con reintentos)
        for attempt in range(3):
            await asyncio.sleep(4)
            ready = await page.evaluate(
                """() => {
                    const f = document.querySelector('iframe#render-iframe');
                    return f && f.contentDocument && f.contentDocument.body && f.contentDocument.body.innerText.length > 50;
                }"""
            )
            if ready:
                break
            await asyncio.sleep(2)
    except Exception as e:
        return {**session, "error": f"navigation: {e}"}

    # Extraer contenido del iframe
    try:
        iframe_data = await page.evaluate(
            """() => {
                const iframes = document.querySelectorAll('iframe');
                for (const f of iframes) {
                    if (f.id === 'render-iframe' && f.contentDocument && f.contentDocument.body) {
                        const text = f.contentDocument.body.innerText || '';
                        const title = f.contentDocument.title || '';
                        const url = f.contentDocument.location ? f.contentDocument.location.href : '';
                        // detectar links en el iframe
                        const links = Array.from(f.contentDocument.querySelectorAll('a')).map(a => ({
                            text: (a.textContent || '').trim().slice(0, 100),
                            href: a.href,
                        })).filter(l => l.href).slice(0, 30);
                        // detectar inputs
                        const inputs = Array.from(f.contentDocument.querySelectorAll('input, textarea, select')).map(i => ({
                            tag: i.tagName.toLowerCase(),
                            type: i.type || '',
                            name: i.name || '',
                            placeholder: i.placeholder || '',
                        }));
                        return {title, url, text, links, inputs, textLength: text.length};
                    }
                }
                return null;
            }"""
        )
    except Exception as e:
        return {**session, "error": f"iframe: {e}"}

    if not iframe_data:
        return {**session, "error": "no iframe content"}

    # Calcular indicadores de fricción
    text_lower = iframe_data["text"].lower()
    friction_indicators = []
    for kw in FRICTION_KEYWORDS:
        if kw in text_lower:
            # encontrar contexto
            idx = text_lower.find(kw)
            context = iframe_data["text"][max(0, idx - 30) : idx + 60].strip()
            friction_indicators.append({"keyword": kw, "context": context})

    return {
        **session,
        "playback": {
            "iframeTitle": iframe_data["title"],
            "iframeUrl": iframe_data["url"],
            "pageTextLength": iframe_data["textLength"],
            "pageTextPreview": iframe_data["text"][:1500],
            "pageTextFull": iframe_data["text"],
            "links": iframe_data["links"],
            "inputs": iframe_data["inputs"],
            "frictionKeywordsFound": friction_indicators,
            "frictionScore": len(friction_indicators),
        },
    }


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--limit", type=int, default=5, help="Número de sesiones a procesar"
    )
    parser.add_argument("--output", type=str, default=None)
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
            f"C:/Users/DianaCruzRosales/.browser-use-env/sessions_details_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
        )
    )

    async with async_playwright() as p:
        browser = await p.chromium.connect_over_cdp(CDP_URL)
        print(f"✅ Conectado a Chrome en {CDP_URL}")

        context = (
            browser.contexts[0] if browser.contexts else await browser.new_context()
        )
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
        if "sign-in" in page.url.lower() or "login" in page.url.lower():
            print("⚠️  Login multi-step...")
            await perform_login(page, email, password)
            await page.goto(
                recordings_url, wait_until="domcontentloaded", timeout=60000
            )
            try:
                await page.wait_for_load_state("networkidle", timeout=10000)
            except Exception:
                pass

        # Paso 1: lista
        print(f"\n→ Extrayendo lista de {args.limit} sesiones...")
        sessions = await extract_sessions_from_list(page, args.limit)
        print(f"   ✅ {len(sessions)} sesiones")

        # Paso 2: detalle de cada una
        print(f"\n→ Navegando a cada sesión para extraer detalles...")
        results = []
        for i, session in enumerate(sessions, 1):
            print(f"\n   [{i}/{len(sessions)}] sessionId={session.get('sessionId', '?')[:12]}")
            print(
                f"        {session.get('location', '?')[:30]:30} | {session.get('entryPage', '?')[:35]:35} | {session.get('duration', '?'):8}"
            )
            details = await extract_session_details(page, session)
            results.append(details)

        # Guardar
        output_path.parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "extractedAt": datetime.now().isoformat(),
                    "websiteId": website_id,
                    "count": len(results),
                    "sessions": results,
                },
                f,
                indent=2,
                ensure_ascii=False,
            )
        print(f"\n   📁 Guardado en: {output_path}")

        # Resumen de fricción
        print(f"\n=== Resumen de fricción detectada ===")
        for r in results:
            pb = r.get("playback", {})
            if "error" in r:
                print(f"  ❌ {r.get('sessionId', '?')[:8]}... ERROR: {r.get('error')}")
            else:
                score = pb.get("frictionScore", 0)
                indicators = pb.get("frictionKeywordsFound", [])
                kw_str = ", ".join(i["keyword"] for i in indicators[:5]) or "ninguna"
                print(
                    f"  Sesión {r.get('sessionId', '?')[:8]}... | score={score} | kws: {kw_str}"
                )

        await browser.close()
        return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
