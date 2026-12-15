#!/usr/bin/env python3
"""
preparar-fondo.py RUTA — qué se muestra y qué se analiza de un fondo (ver lib/preparacion_fondo.py).

Imprime una línea JSON: {"tipo": "imagen"|"video", "mostrar", "primer", "muestra", "perfil"} y, para
un vídeo, "mpv". Para una imagen sin ajustes las tres rutas son la propia imagen; con corrección, su
copia ajustada; para un vídeo, `primer` y `muestra` son fotogramas en caché. Los ajustes de la ficha
del fondo (`wallpapers.json`) se leen aquí, así que nadie tiene que pasarlos.

Lo llaman wallpaper.sh (antes de aplicar) y el acento de AGS (para saber qué analizar). Sale con 1 y
el motivo en stderr si el fichero no existe o un vídeo no se deja leer; quien llama se degrada.
"""

import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))

import ajustes_fondo as af        # noqa: E402
import preparacion_fondo as pf   # noqa: E402


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print("uso: preparar-fondo.py RUTA", file=sys.stderr)
        return 2
    try:
        print(json.dumps(pf.preparar(argv[0], *af.de_config(argv[0]))))
    except (pf.FalloPreparacion, OSError) as e:
        print(f"preparar-fondo: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
