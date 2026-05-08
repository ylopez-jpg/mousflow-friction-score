#!/usr/bin/env python3
"""
extract_midpoint_frames.py

Lee archivos de video, calcula su duración total, encuentra el punto medio exacto,
y extrae el frame que aparece justo en ese momento.

Uso:
    python extract_midpoint_frames.py [carpeta_entrada] [carpeta_salida]

Por defecto:
    - carpeta_entrada = .
    - carpeta_salida  = frames_extraidos
"""

import os
import sys
import json
import subprocess
from pathlib import Path

try:
    import imageio_ffmpeg
    FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()
except ImportError:
    FFMPEG_EXE = "ffmpeg"

VIDEO_EXTENSIONS = (".mp4", ".avi", ".mov", ".mkv", ".wmv", ".flv", ".webm", ".m4v")


def get_duration_seconds(video_path: str) -> float:
    """Obtiene la duración exacta del video en segundos usando ffmpeg."""
    cmd = [FFMPEG_EXE, "-i", video_path, "-f", "null", "-"]
    result = subprocess.run(
        cmd, capture_output=True, text=True,
        encoding="utf-8", errors="ignore"
    )
    stderr = result.stderr

    for line in stderr.splitlines():
        if "Duration:" in line:
            # Formato: Duration: 00:01:23.45, start: ...
            time_str = line.split("Duration:")[1].split(",")[0].strip()
            h, m, s = time_str.split(":")
            return float(h) * 3600 + float(m) * 60 + float(s)

    raise RuntimeError(f"No se pudo obtener la duración de {video_path}")


def extract_frame_at_time(video_path: str, seconds: float, output_path: str):
    """Extrae un frame exacto en el tiempo especificado (segundos)."""
    # -ss después de -i = seek preciso (decodifica hasta el punto exacto)
    cmd = [
        FFMPEG_EXE,
        "-i", video_path,
        "-ss", str(seconds),
        "-vframes", "1",
        "-q:v", "2",
        output_path,
    ]
    subprocess.run(cmd, capture_output=True, check=True)


def process_video(video_path: str, output_dir: str) -> dict:
    """Procesa un video: duración -> mitad -> extraer frame."""
    filename = Path(video_path).name
    base_name = Path(video_path).stem

    # 1. Obtener duración exacta
    duration = get_duration_seconds(video_path)

    # 2. Calcular punto medio exacto
    midpoint = duration / 2

    # 3. Extraer frame en el punto medio
    os.makedirs(output_dir, exist_ok=True)
    output_filename = f"{base_name}_mitad_{midpoint:.3f}s.png"
    output_path = os.path.join(output_dir, output_filename)

    extract_frame_at_time(video_path, midpoint, output_path)

    return {
        "archivo": filename,
        "duracion_segundos": round(duration, 3),
        "punto_medio_segundos": round(midpoint, 3),
        "frame_guardado": output_path,
    }


def main():
    input_dir = sys.argv[1] if len(sys.argv) > 1 else "."
    output_dir = sys.argv[2] if len(sys.argv) > 2 else "frames_extraidos"

    input_path = Path(input_dir)
    if not input_path.exists():
        print(f"ERROR: La carpeta no existe: {input_dir}")
        sys.exit(1)

    results = []
    videos_found = False

    print("=" * 60)
    print("Extract Midpoint Frames")
    print("=" * 60)
    print(f"Carpeta entrada: {input_dir}")
    print(f"Carpeta salida:  {output_dir}")
    print("-" * 60)

    for ext in VIDEO_EXTENSIONS:
        for video_file in sorted(input_path.glob(f"*{ext}")):
            videos_found = True
            video_path = str(video_file)
            print(f"\nProcesando: {video_file.name}")

            try:
                result = process_video(video_path, output_dir)
                results.append(result)
                print(f"  Duración:   {result['duracion_segundos']}s")
                print(f"  Mitad:      {result['punto_medio_segundos']}s")
                print(f"  Frame:      {result['frame_guardado']}")
            except Exception as e:
                print(f"  ERROR: {e}")
                results.append({"archivo": video_file.name, "error": str(e)})

    if not videos_found:
        print("\nNo se encontraron archivos de video.")
        print(f"Extensiones buscadas: {VIDEO_EXTENSIONS}")
        sys.exit(1)

    summary_path = Path(output_dir) / "resumen.json"
    with open(summary_path, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)

    ok_count = len([r for r in results if "error" not in r])
    err_count = len([r for r in results if "error" in r])

    print("\n" + "=" * 60)
    print(f"Procesados: {ok_count}")
    print(f"Errores:    {err_count}")
    print(f"Resumen:    {summary_path}")
    print("=" * 60)


if __name__ == "__main__":
    main()
