"""Puente entre browser-use (Python) y el pipeline Node.js del proyecto.

Toma el JSON generado por extract_session_details.py y lo convierte
al formato esperado por build-report.js (last_sessions.json).

Usage:
    python bridge_to_node.py --input sessions_details_*.json
"""
import argparse
import json
import sys
from datetime import datetime
from pathlib import Path


def parse_session(s: dict) -> dict:
    """Convierte una sesión del formato browser-use al formato Mouseflow API."""
    pb = s.get("playback", {})
    friction_keywords = pb.get("frictionKeywordsFound", [])
    friction_score = pb.get("frictionScore", 0)
    # Mapear score 0-5 a frictionLabel
    if friction_score >= 4:
        label = "Very Unhappy"
    elif friction_score >= 2:
        label = "Unhappy"
    elif friction_score >= 1:
        label = "low"
    else:
        label = "none"

    location = s.get("location", "")
    country = "MX" if "MX" in location else ""
    city = location.replace(", MX", "").strip() if "MX" in location else location

    variables = s.get("variables", {})

    return {
        "sessionId": s.get("sessionId"),
        "recordingUrl": s.get("recordingUrl"),
        "date": s.get("created", "").split("T")[0] if s.get("created") else None,
        "startedAt": s.get("created"),
        "lastActivity": s.get("lastSeen"),
        "duration": s.get("durationMs", 0),
        "engagementTime": 0,
        "frictionScore": min(5, friction_score),  # mouseflow 0-5
        "frictionLabel": label,
        "frictionEvents": [
            {"type": kw.get("keyword", "unknown"), "context": kw.get("context", "")}
            for kw in friction_keywords
        ],
        "device": s.get("device", ""),
        "os": s.get("os", ""),
        "browser": s.get("browser", ""),
        "screenRes": "",
        "pagesCount": s.get("pages", 0),
        "entryUrl": s.get("entryPage"),
        "entryPage": s.get("entryPage", "").split("/")[-1] if s.get("entryPage") else "",
        "visitedUrls": [s.get("entryPage")] if s.get("entryPage") else [],
        "country": country,
        "city": city,
        "referrer": s.get("referrer"),
        "referrerType": "Search" if "google" in (s.get("referrer") or "").lower() else "Direct",
        "variables": variables,
        "tags": ["browser-use-extracted", f"friction-score:{friction_score}"],
        "hasMedia": True,
        "mediaUrl": s.get("recordingUrl"),
        "_browserUseExtraction": {
            "playback": pb,
            "extractedAt": s.get("_extractedAt"),
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--input",
        type=str,
        required=True,
        help="Archivo JSON de extract_session_details.py",
    )
    parser.add_argument(
        "--output",
        type=str,
        default=None,
        help="Archivo de salida (default: last_sessions.json en el proyecto)",
    )
    args = parser.parse_args()

    input_path = Path(args.input)
    if not input_path.exists():
        print(f"❌ No existe {input_path}", file=sys.stderr)
        return 1

    with open(input_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    sessions_in = data.get("sessions", [])
    print(f"📂 {len(sessions_in)} sesiones en {input_path.name}")

    # Convertir
    sessions_out = [parse_session(s) for s in sessions_in if s.get("sessionId")]
    print(f"✅ {len(sessions_out)} sesiones convertidas al formato Mouseflow API")

    # Output
    if args.output:
        output_path = Path(args.output)
    else:
        output_path = Path(
            "C:/Users/DianaCruzRosales/Desktop/Proyectos/mouseflow-friction-score/last_sessions.json"
        )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(sessions_out, f, indent=2, ensure_ascii=False)
    print(f"📁 Guardado en: {output_path}")

    # Stats
    print(f"\n=== Estadísticas ===")
    by_label = {}
    for s in sessions_out:
        label = s.get("frictionLabel", "none")
        by_label[label] = by_label.get(label, 0) + 1
    for label, count in sorted(by_label.items()):
        print(f"  {label}: {count}")
    print(f"\n💡 Ahora puedes ejecutar:")
    print(f"   cd 'C:/Users/DianaCruzRosales/Desktop/Proyectos/mouseflow-friction-score'")
    print(f"   npm run build:report")

    return 0


if __name__ == "__main__":
    sys.exit(main())
