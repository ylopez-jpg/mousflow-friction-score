"""Captura screenshots de las 15 sesiones del 6-10 de julio.

Usa el Chrome ya abierto con debug port 9222 (sesión iniciada en Mouseflow).
Abre cada sesión en una nueva pestaña, espera a que cargue el reproductor,
y toma un screenshot del iframe del reproductor.

Usage:
    python capture_week_screenshots.py [--input FILE] [--output-dir DIR]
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


def slugify(s: str) -> str:
    s = re.sub(r"[^\w\s-]", "", s.lower())
    s = re.sub(r"[-\s]+", "_", s).strip("_")
    return s[:40]


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=str, default=None)
    parser.add_argument(
        "--output-dir",
        type=str,
        default="C:/Users/DianaCruzRosales/.browser-use-env/capturas_semana_julio",
    )
    args = parser.parse_args()

    # Encontrar input
    if args.input:
        input_path = Path(args.input)
    else:
        browseruse_dir = Path("C:/Users/DianaCruzRosales/.browser-use-env")
        week_files = sorted(browseruse_dir.glob("sessions_week_*.json"))
        if not week_files:
            print("❌ No hay sessions_week_*.json. Ejecuta primero extract_week_api.js")
            return 1
        input_path = week_files[-1]

    with open(input_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    sessions = data.get("sessions", [])
    print(f"📂 {len(sessions)} sesiones en {input_path.name}")

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    print(f"📁 Output: {output_dir}")

    async with async_playwright() as p:
        browser = await p.chromium.connect_over_cdp(CDP_URL)
        print(f"✅ Conectado a Chrome en {CDP_URL}")
        context = browser.contexts[0]

        results = []
        for i, s in enumerate(sessions, 1):
            sid = s.get("sessionId", "?")
            day = s.get("_dateFilter", "?")
            city = slugify(s.get("city", "unknown") or "unknown")
            entry = slugify(s.get("entryPage", "home") or "home")
            friction = s.get("frictionScore", 0)
            print(f"\n   [{i}/{len(sessions)}] {sid[:12]}... ({day}, {city}, friction={friction})")

            playback_url = s.get("recordingUrl") or s.get("playbackUrl")
            if not playback_url:
                print(f"   ⚠️  No playbackUrl")
                continue

            # Si playback_url es relativa, agregar dominio
            if playback_url.startswith("/"):
                playback_url = f"https://app.mouseflow.com{playback_url}"
            # Si viene la URL completa del player con /play, esa es la correcta
            # Si no, agregar /play
            if not playback_url.endswith("/play") and "/playback" not in playback_url:
                # La API devuelve playbackUrl tipo .../recordings/{id}/playback o playbackPath
                # Probamos con /play si no tiene sufijo
                pass

            # Abrir nueva pestaña
            try:
                page = await context.new_page()
                await page.goto(playback_url, wait_until="domcontentloaded", timeout=60000)
                # Esperar al iframe del reproductor
                ready = False
                for attempt in range(5):
                    await asyncio.sleep(4)
                    ready = await page.evaluate(
                        """() => {
                            const f = document.querySelector('iframe#render-iframe');
                            return f && f.contentDocument && f.contentDocument.body && f.contentDocument.body.innerText.length > 50;
                        }"""
                    )
                    if ready:
                        break
                if not ready:
                    print(f"   ⚠️  iframe no cargó, capturando viewport igual")
                # Esperar un poco más para que el replayer cargue frames
                await asyncio.sleep(3)
                # Tomar screenshot del iframe
                filename = f"{day}_{i:02d}_{city}_{entry}_f{friction}.png"
                filepath = output_dir / filename
                iframe = await page.query_selector("iframe#render-iframe")
                if iframe:
                    await iframe.screenshot(path=str(filepath), timeout=30000)
                else:
                    # fallback: screenshot de toda la página
                    await page.screenshot(path=str(filepath), timeout=30000)
                print(f"   📸 {filename}")
                results.append(
                    {
                        "sessionId": sid,
                        "date": day,
                        "city": s.get("city"),
                        "entryPage": s.get("entryPage"),
                        "frictionScore": friction,
                        "screenshot": str(filepath),
                        "recordingUrl": playback_url,
                    }
                )
                # Cerrar pestaña
                await page.close()
            except Exception as e:
                print(f"   ✗ Error: {e}")

        # Guardar índice
        index_file = output_dir / "captures_index.json"
        with open(index_file, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "capturedAt": datetime.now().isoformat(),
                    "dateRange": data.get("dateRange"),
                    "count": len(results),
                    "captures": results,
                },
                f,
                indent=2,
                ensure_ascii=False,
            )
        print(f"\n📋 Índice: {index_file}")
        print(f"✅ {len(results)}/{len(sessions)} screenshots capturados")
        await browser.close()
        return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
