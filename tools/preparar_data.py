"""
AgroSol IoT - Prepara la carpeta data/ para subirla al ESP32 (LittleFS).

Toma la interfaz de web/ y comprime cada archivo con gzip (las fuentes .woff2 ya
vienen comprimidas y se copian tal cual). El firmware entrega los .gz al navegador
con 'Content-Encoding: gzip', así todo cabe en la memoria del ESP32.

Uso (desde la carpeta del proyecto):   python tools/preparar_data.py
Después, en PlatformIO:                 Upload Filesystem Image
"""
import gzip
import shutil
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
WEB = RAIZ / "web"
DATA = RAIZ / "data"
SIN_COMPRIMIR = {".woff2", ".png", ".jpg", ".jpeg", ".gif", ".webp"}
LIMITE_BYTES = 1_350_000      # partición LittleFS por defecto del ESP32 (≈1.375 MB)
LIMITE_RUTA = 31              # largo máximo seguro de ruta en LittleFS


def main():
    if DATA.exists():
        shutil.rmtree(DATA)
    total = 0
    for origen in sorted(WEB.rglob("*")):
        if origen.is_dir():
            continue
        rel = origen.relative_to(WEB).as_posix()
        if origen.suffix.lower() in SIN_COMPRIMIR:
            destino = DATA / rel
            destino.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(origen, destino)
        else:
            destino = DATA / (rel + ".gz")
            destino.parent.mkdir(parents=True, exist_ok=True)
            with open(origen, "rb") as f_in, gzip.open(destino, "wb", compresslevel=9) as f_out:
                shutil.copyfileobj(f_in, f_out)
        ruta = "/" + destino.relative_to(DATA).as_posix()
        if len(ruta) > LIMITE_RUTA:
            raise SystemExit(f"Ruta demasiado larga para LittleFS ({len(ruta)} > {LIMITE_RUTA}): {ruta}")
        tam = destino.stat().st_size
        total += tam
        print(f"{ruta:<34} {tam / 1024:7.1f} KB")
    print(f"\nTotal: {total / 1024:.0f} KB de {LIMITE_BYTES / 1024:.0f} KB disponibles")
    if total > LIMITE_BYTES:
        raise SystemExit("No entra en la memoria del ESP32: quita archivos de web/ o usa una partición más grande.")
    print("Listo. Ahora usa 'Upload Filesystem Image' en PlatformIO.")


if __name__ == "__main__":
    main()
