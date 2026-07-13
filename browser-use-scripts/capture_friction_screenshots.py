"""Captura screenshots de sesiones con fricción detectada.

Para cada sesión con frictionScore > 0 (o sesiones con mayor duración/páginas):
1. Navega a la página de playback
2. Captura screenshot del iframe
3. Guarda con nombre descriptivo en directorio de capturas

Usage:
    python capture_friction_screenshots.py [--input FILE] [--output-dir DIR]
"""
import argparse
import asyncio
import json
import os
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


async def perform_login(page, email: str, password: str) -> None:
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


def slugify(s: str) -> str:
    """Convierte texto a un nombre de archivo seguro."""
    s = re.sub(r"[^\w\s-]", "", s.lower())
    s = re.sub(r"[-\s]+", "_", s).strip("_")
    return s[:50]


import re  # para slugify


async def capture_screenshot(page, session: dict, output_dir: Path) -> str | None:
    """Captura screenshot de la página de playback."""
    play_url = session.get("playUrl")
    if not play_url:
        return None
    full_url = f"https://app.mouseflow.com{play_url}"
    print(f"   → Navegando a {session['sessionId'][:12]}...")
    try:
        await page.goto(full_url, wait_until="domcontentloaded", timeout=60000)
        try:
            await page.wait_for_load_state("networkidle", timeout=8000)
        except Exception:
            pass
        # Esperar a que el iframe tenga contenido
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
        print(f"   ⚠️  Navigation error: {e}")
        return None

    # Capturar screenshot del iframe
    try:
        iframe_element = await page.query_selector("iframe#render-iframe")
        if not iframe_element:
            print("   ⚠️  No iframe element found")
            return None

        # Generar nombre
        sid = session.get("sessionId", "unknown")[:12]
        location = slugify(session.get("location", "unknown"))
        page_name = slugify(session.get("entryPage", "unknown").split("/")[-1] or "home")
        friction = session.get("playback", {}).get("frictionScore", 0)
        filename = f"{sid}_{location}_{page_name}_f{friction}.png"
        filepath = output_dir / filename

        # Screenshot solo del iframe
        await iframe_element.screenshot(path=str(filepath), timeout=30000)
        print(f"   📸 {filename}")
        return str(filepath)
    except Exception as e:
        print(f"   ⚠️  Screenshot error: {e}")
        return None


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--input",
        type=str,
        default=None,
        help="Archivo JSON con sesiones (de extract_session_details.py)",
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default="C:/Users/DianaCruzRosales/.browser-use-env/capturas_browseruse",
    )
    parser.add_argument(
        "--limit", type=int, default=5, help="Máximo de sesiones a capturar"
    )
    parser.add_argument(
        "--min-friction",
        type=int,
        default=1,
        help="Score mínimo de fricción para capturar (default 1)",
    )
    parser.add_argument(
        "--include-all",
        action="store_true",
        help="Capturar incluso sesiones sin fricción detectada",
    )
    args = parser.parse_args()

    # Cargar sesiones
    if args.input:
        with open(args.input, "r", encoding="utf-8") as f:
            data = json.load(f)
        sessions = data.get("sessions", [])
        print(f"📂 {len(sessions)} sesiones cargadas de {args.input}")
    else:
        # Si no se pasa input, buscar el archivo más reciente
        browseruse_dir = Path("C:/Users/DianaCruzRosales/.browser-use-env")
        details_files = sorted(browseruse_dir.glob("sessions_details_*.json"))
        if not details_files:
            print("❌ No hay archivos de sesiones. Ejecuta primero extract_session_details.py")
            return 1
        latest = details_files[-1]
        print(f"📂 Usando {latest.name}")
        with open(latest, "r", encoding="utf-8") as f:
            data = json.load(f)
        sessions = data.get("sessions", [])

    # Filtrar
    if not args.include_all:
        sessions = [
            s
            for s in sessions
            if s.get("playback", {}).get("frictionScore", 0) >= args.min_friction
        ]
        print(
            f"🔍 Filtradas a {len(sessions)} sesiones con frictionScore >= {args.min_friction}"
        )
    sessions = sessions[: args.limit]

    if not sessions:
        print("⚠️  No hay sesiones que coincidan con los criterios")
        return 0

    # Crear dir de salida
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    print(f"📁 Output: {output_dir}")

    email = os.getenv("MOUSEFLOW_EMAIL")
    password = os.getenv("MOUSEFLOW_PASSWORD")
    website_id = os.getenv("MOUSEFLOW_WEBSITE_ID")

    async with async_playwright() as p:
        browser = await p.chromium.connect_over_cdp(CDP_URL)
        print(f"✅ Conectado a Chrome en {CDP_URL}")

        context = (
            browser.contexts[0] if browser.contexts else await browser.new_context()
        )
        page = context.pages[0] if context.pages else await context.new_page()

        # Login check
        recordings_url = f"https://app.mouseflow.com/websites/{website_id}/recordings"
        await page.goto(recordings_url, wait_until="domcontentloaded", timeout=60000)
        if "sign-in" in page.url.lower() or "login" in page.url.lower():
            print("⚠️  Login multi-step...")
            await perform_login(page, email, password)

        # Capturar cada sesión
        print(f"\n→ Capturando screenshots ({len(sessions)} sesiones)...")
        results = []
        for i, session in enumerate(sessions, 1):
            print(f"\n   [{i}/{len(sessions)}]")
            filepath = await capture_screenshot(page, session, output_dir)
            if filepath:
                results.append({"sessionId": session["sessionId"], "screenshot": filepath})

        # Guardar índice
        index_file = output_dir / "captures_index.json"
        with open(index_file, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "capturedAt": datetime.now().isoformat(),
                    "count": len(results),
                    "captures": results,
                },
                f,
                indent=2,
                ensure_ascii=False,
            )
        print(f"\n   📋 Índice: {index_file}")
        print(f"\n✅ {len(results)}/{len(sessions)} screenshots capturados")

        await browser.close()
        return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
