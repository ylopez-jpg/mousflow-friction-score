"""Extrae 3 sesiones por día del 6 al 10 de julio usando el datepicker de Mouseflow.

Hace click en cada día del rango y extrae las primeras 3 sesiones de cada día.
Usa el Chrome ya abierto con debug port 9222 y sesión iniciada.

Usage:
    python extract_week_dates.py [--start-date 2026-07-06] [--end-date 2026-07-10] [--per-day 3]
"""
import argparse
import asyncio
import json
import os
import sys
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv
from playwright.async_api import async_playwright

ENV_PATH = Path(
    "C:/Users/DianaCruzRosales/Desktop/Proyectos/mouseflow-friction-score/.env"
)
load_dotenv(ENV_PATH)

CDP_URL = "http://127.0.0.1:9222"


async def click_date_in_datepicker(page, day: int, month: int, year: int) -> bool:
    """Click un día específico en el datepicker abierto."""
    # El datepicker jQuery UI tiene data-month (0-indexed), data-year
    js = """(args) => {
        const {day, month, year} = args;
        const links = document.querySelectorAll('.ui-datepicker-calendar a.ui-state-default');
        for (const a of links) {
            const td = a.closest('td');
            if (!td) continue;
            if (td.classList.contains('ui-datepicker-unselectable')) continue;
            const dMonth = parseInt(td.getAttribute('data-month'));
            const dYear = parseInt(td.getAttribute('data-year'));
            const dDay = parseInt(a.textContent.trim());
            if (dMonth === month && dYear === year && dDay === day) {
                a.click();
                return {clicked: true, day: dDay};
            }
        }
        return {clicked: false, day: null};
    }"""
    result = await page.evaluate(js, {"day": day, "month": month, "year": year})
    return result.get("clicked", False)


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--start-date", type=str, default="2026-07-06")
    parser.add_argument("--end-date", type=str, default="2026-07-10")
    parser.add_argument("--per-day", type=int, default=3)
    parser.add_argument("--output", type=str, default=None)
    args = parser.parse_args()

    website_id = os.getenv("MOUSEFLOW_WEBSITE_ID")
    if not website_id:
        print("❌ MOUSEFLOW_WEBSITE_ID no encontrada en .env", file=sys.stderr)
        return 2

    output_path = (
        Path(args.output)
        if args.output
        else Path(
            f"C:/Users/DianaCruzRosales/.browser-use-env/sessions_week_{args.start_date}_to_{args.end_date}.json"
        )
    )

    start = datetime.strptime(args.start_date, "%Y-%m-%d")
    end = datetime.strptime(args.end_date, "%Y-%m-%d")
    days = []
    current = start
    while current <= end:
        days.append(current)
        current += timedelta(days=1)
    print(f"📅 Rango: {args.start_date} a {args.end_date} ({len(days)} días)")

    async with async_playwright() as p:
        browser = await p.chromium.connect_over_cdp(CDP_URL)
        print(f"✅ Conectado a Chrome en {CDP_URL}")

        context = browser.contexts[0]
        page = None
        for p_ in context.pages:
            if "mouseflow.com" in p_.url and "recordings" in p_.url:
                page = p_
                break
        if not page:
            print("❌ No se encontró pestaña de Mouseflow /recordings")
            await browser.close()
            return 1
        print(f"📑 Pestaña Mouseflow: {page.url}")

        # Asegurar que la lista está cargada
        recordings_url = (
            f"https://app.mouseflow.com/websites/{website_id}/recordings"
        )
        if "recordings" not in page.url:
            await page.goto(recordings_url, wait_until="domcontentloaded", timeout=60000)
        try:
            await page.wait_for_load_state("networkidle", timeout=10000)
        except Exception:
            pass
        await page.wait_for_selector("table[data-session-id]", timeout=60000)
        await asyncio.sleep(2)

        all_selected = []
        for day_dt in days:
            day_str = day_dt.strftime("%Y-%m-%d")
            print(f"\n→ Día {day_str}:")

            # Abrir el datepicker haciendo click en "Last 30 days"
            await page.get_by_text("Last 30 days", exact=True).first.click()
            await asyncio.sleep(1.5)

            # El datepicker usa mes 0-indexed: Julio = 6
            clicked = await click_date_in_datepicker(
                page, day_dt.day, day_dt.month - 1, day_dt.year
            )
            if not clicked:
                print(f"   ⚠️  No pude hacer click en {day_str}")
                continue

            # Esperar a que cargue la lista filtrada
            try:
                await page.wait_for_load_state("networkidle", timeout=15000)
            except Exception:
                pass
            await page.wait_for_selector("table[data-session-id]", timeout=30000)
            await asyncio.sleep(2)

            # Extraer sesiones
            sessions = await page.evaluate(
                """() => {
                    const tables = document.querySelectorAll('table[data-session-id]');
                    const out = [];
                    for (const t of tables) {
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
                            if (cls.includes('data-location')) session.location = c.textContent.trim().replace(/\\s+/g, ' ');
                            else if (cls.includes('data-referrer')) { const a = c.querySelector('a'); session.referrer = a ? a.textContent.trim() : c.textContent.trim(); }
                            else if (cls.includes('data-last-page')) { const a = c.querySelector('a.js-entrypage-link'); session.entryPage = a ? a.getAttribute('data-filter') : c.textContent.trim(); }
                            else if (cls.includes('data-last-seen')) session.lastSeen = c.textContent.trim();
                            else if (cls.includes('data-pages')) { const m = c.textContent.trim().match(/^\\d+/); session.pages = m ? parseInt(m[0]) : null; }
                            else if (cls.includes('data-duration')) session.duration = c.textContent.trim();
                            else if (cls.includes('data-device')) { const icon = c.querySelector('i.icon-device'); if (icon) { const matches = icon.className.match(/icon-device--(\\w+)/g) || []; const parts = matches.map(m => m.replace('icon-device--', '')); session.device = parts.join('/'); session.browser = parts[0] || null; session.os = parts[1] || null; } }
                        }
                        out.push(session);
                    }
                    return out;
                }"""
            )

            # Verificar que las fechas realmente coinciden
            matching = []
            for s in sessions:
                if not s.get("created"):
                    continue
                try:
                    dt = datetime.fromisoformat(s["created"].replace("Z", "+00:00"))
                    if dt.date() == day_dt.date():
                        matching.append(s)
                except Exception:
                    continue

            print(f"   Sesiones del día {day_str}: {len(matching)} (total mostradas: {len(sessions)})")
            day_selected = matching[: args.per_day]
            for s in day_selected:
                s["_dateFilter"] = day_str
                all_selected.append(s)
                print(
                    f"     ✓ {s.get('sessionId', '?')[:12]}... | {s.get('location', '?')[:25]:25} | {s.get('entryPage', '?')[:35]:35}"
                )
            if len(matching) < args.per_day:
                print(
                    f"   ⚠️  Solo {len(matching)} sesiones (pedidas {args.per_day})"
                )

        # Guardar
        output_path.parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "extractedAt": datetime.now().isoformat(),
                    "websiteId": website_id,
                    "dateRange": {"start": args.start_date, "end": args.end_date},
                    "perDay": args.per_day,
                    "totalSelected": len(all_selected),
                    "sessions": all_selected,
                },
                f,
                indent=2,
                ensure_ascii=False,
            )
        print(f"\n📁 Guardado en: {output_path}")
        print(f"✅ Total: {len(all_selected)} sesiones")

        # Resumen final
        print(f"\n=== Resumen final ===")
        by_day = defaultdict(int)
        for s in all_selected:
            by_day[s["_dateFilter"]] += 1
        for day in sorted(by_day.keys()):
            print(f"  {day}: {by_day[day]} sesiones")

        await browser.close()
        return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
