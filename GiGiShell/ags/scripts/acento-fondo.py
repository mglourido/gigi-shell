#!/usr/bin/env python3
"""Extrae tres acentos adaptativos de un fondo de escritorio.

Uso: `acento-fondo.py <imagen> [--fondo-barra=#rrggbb] [--parametros=<json>]`.

Los valores y rangos predeterminados viven en `config/acento-parametros.json`;
`--parametros` contiene los cambios del usuario y cada valor se valida contra esos
rangos. `--fondo-barra` fija el color de fondo usado para comprobar contraste.

Éxito devuelve una línea JSON con `acentos` corregidos y `brutos` extraídos. Los
acentos conservan tres papeles visuales (principal, secundario y terciario). Los
fallos devuelven código 1 sin salida JSON, para que AGS use la paleta de fábrica.
Un fondo sin acento emite además `sin-acento` por stderr: AGS puede cachear ese
resultado por imagen, pero no los errores del entorno.

La selección limita la influencia de la cobertura y requiere croma real: el tono
de píxeles casi negros o grises no es fiable. La corrección eleva luminosidad y,
si hace falta, reduce saturación para cumplir el contraste con la barra.
"""

from __future__ import annotations

import colorsys
import json
import math
import os
import sys

# Lo que se escribe en stderr cuando la imagen no tiene acento que sacar. Es
# CONTRATO con `servicios/fondos/acento.ts`: ver la nota de los códigos de salida.
MARCA_SIN_ACENTO = "sin-acento"


class SinAcento(Exception):
    """La imagen no tiene ningún color del que sacar un acento."""

# Fondo de la barra por defecto (tema "negro"): `$bg-bar` de `estilos/_colores.scss`.
# Solo vale cuando nadie pasa `--fondo-barra`; los de los otros temas viven en
# `servicios/apariencia/fondoShellVar.ts`, que es quien los pasa.
FONDO_BARRA_DEFECTO = (8, 8, 12)
OPCION_FONDO_BARRA = "--fondo-barra="
OPCION_PARAMETROS = "--parametros="

# Los valores de fábrica: junto al script, en `../config/` (con el symlink de
# `~/.config/ags` al repo, `realpath` lleva siempre al checkout).
RUTA_DEFECTOS = os.path.join(
    os.path.dirname(os.path.realpath(__file__)), "..", "config", "acento-parametros.json")

# Claves que se usan como entero (cuentan píxeles de croma o colores).
ENTEROS = {"cromaMin", "cromaMinRelajado", "coloresCuantizacion"}

# PARAMETROS: los umbrales vigentes de esta ejecución, {clave: valor}. Los rellena
# `cargar_parametros()` desde el JSON de fábrica más lo que llegue en `--parametros`.
# Qué hace cada uno, y por qué el valor de fábrica es el que es:
#
# CORRECCIÓN (`corregir`)
#   satMin, satMax, valMin — límites de saturación y luminosidad del resultado.
#   contrasteMin — 4.5 es el AA de WCAG para texto normal.
#   satMinLavado — hasta dónde se puede lavar la saturación cuando ni con v=1 se
#     llega al contraste (azules y rojos puros).
#
# CANDIDATOS (`candidatos`)
#   cromaMin* y satMinCandidato* — descartan tonos sin color suficiente; los
#     umbrales relajados permiten extraer candidatos de paletas apagadas.
#   valMinCandidato, valMaxCandidato — fuera de ahí el color es casi negro o casi
#     blanco y su tono vuelve a ser ruido.
#
# PALETA (`candidatos` / `paleta`)
#   coloresCuantizacion — cantidad de colores candidatos.
#   separacionTono, giroAnalogo — separan los acentos o completan los tonos que falten.
#   pesoCobertura — exponente (< 1) que reduce la ventaja de los colores extensos.
PARAMETROS: dict[str, float] = {}


def cargar_parametros(argv: list[str]) -> None:
    """Rellena `PARAMETROS`: fábrica, y encima lo de `--parametros`, acotado."""
    with open(RUTA_DEFECTOS, encoding="utf-8") as f:
        fabrica = json.load(f)["parametros"]

    usuario: dict = {}
    for arg in argv:
        if arg.startswith(OPCION_PARAMETROS):
            usuario = json.loads(arg[len(OPCION_PARAMETROS):])
            if not isinstance(usuario, dict):
                raise ValueError("--parametros espera un objeto JSON")

    desconocidas = set(usuario) - set(fabrica)
    if desconocidas:
        raise ValueError(f"--parametros con claves desconocidas: {sorted(desconocidas)}")

    PARAMETROS.clear()
    for clave, defin in fabrica.items():
        valor = usuario.get(clave, defin["valor"])
        # `bool` es subclase de `int` en Python: `true` no es un umbral.
        if isinstance(valor, bool) or not isinstance(valor, (int, float)) or not math.isfinite(valor):
            raise ValueError(f"--parametros: {clave} no es un número")
        valor = min(max(valor, defin["min"]), defin["max"])
        PARAMETROS[clave] = round(valor) if clave in ENTEROS else float(valor)


def luminancia(rgb: tuple[int, int, int]) -> float:
    def canal(c: float) -> float:
        c /= 255.0
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (canal(c) for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contraste(a: tuple[int, int, int], b: tuple[int, int, int]) -> float:
    la, lb = luminancia(a), luminancia(b)
    claro, oscuro = max(la, lb), min(la, lb)
    return (claro + 0.05) / (oscuro + 0.05)


def candidatos(ruta: str) -> list[tuple[int, int, int]]:
    """Los colores con color de la imagen, del más 'de la casa' al menos."""
    import warnings

    from PIL import Image

    with warnings.catch_warnings():
        # Un 4K comprimido dispara DecompressionBombWarning de Pillow, que iría a
        # stderr en cada cambio de fondo por una imagen que el usuario eligió a mano.
        warnings.simplefilter("ignore")
        with Image.open(ruta) as im:
            # `draft()` es GRATIS y ahorra un tercio del coste en los JPEG: le pide
            # al decodificador que descomprima ya reducido (la escala 1/2, 1/4 o 1/8
            # del propio DCT), así que el 4K nunca llega a existir entero en RAM. En
            # PNG no hace nada —no hay decodificado parcial que pedir— y por eso el
            # PNG no admite esa reducción durante la decodificación.
            im.draft("RGB", (160, 160))
            # El convert va ANTES del thumbnail a propósito: reducir una imagen en
            # modo P (paleta) resampla ÍNDICES, que Pillow resuelve con NEAREST, y
            # eso cambia los colores que se miden. Cuesta unos ms de más en los
            # pocos fondos que son P y mantiene la medición igual para todos.
            im = im.convert("RGB")
            # 160 px de lado basta: buscamos la paleta, no el detalle, y esto deja el
            # coste por debajo de los 200 ms incluso con un 4K.
            im.thumbnail((160, 160))
            cuantizada = im.quantize(colors=PARAMETROS["coloresCuantizacion"],
                                     method=Image.Quantize.MEDIANCUT)
            colores = cuantizada.convert("RGB").getcolors(maxcolors=1 << 16) or []

    if not colores:
        return []

    total = sum(n for n, _ in colores)

    def puntuar(croma_min: int, sat_min: float) -> list[tuple[int, int, int]]:
        puntuados = []
        for n, rgb in colores:
            if max(rgb) - min(rgb) < croma_min:
                continue
            _, s, v = colorsys.rgb_to_hsv(*(c / 255 for c in rgb))
            if s < sat_min:
                continue
            if not (PARAMETROS["valMinCandidato"] <= v <= PARAMETROS["valMaxCandidato"]):
                continue
            cobertura = n / total
            # La cobertura entra con exponente < 1 para APLASTAR su ventaja (ver
            # `pesoCobertura` en PARAMETROS).
            puntos = (cobertura ** PARAMETROS["pesoCobertura"]) * (0.10 + s) * (0.35 + min(v, 0.9))
            puntuados.append((puntos, rgb))
        puntuados.sort(key=lambda par: par[0], reverse=True)
        return [rgb for _, rgb in puntuados]

    return (puntuar(PARAMETROS["cromaMin"], PARAMETROS["satMinCandidato"])
            or puntuar(PARAMETROS["cromaMinRelajado"], PARAMETROS["satMinCandidatoRelajado"]))


def distancia_tono(a: float, b: float) -> float:
    """Separación entre dos tonos en la rueda de color, en vueltas (0..0.5)."""
    d = abs(a - b) % 1.0
    return min(d, 1.0 - d)


def paleta(ruta: str, cuantos: int = 3) -> list[tuple[int, int, int]]:
    """Los `cuantos` colores más de la casa, con TONOS DISTINTOS entre sí.

    La separación mínima es el punto: sin ella los tres salen del mismo cielo azul
    de la foto y el resultado es el monocromo que tener tres viene a evitar.

    Y cuando la imagen de verdad no tiene tantos tonos (un fondo carmesí entero) no
    se repite el mismo color: se GIRA el principal para sacar sus análogos, que da
    una paleta armónica en vez de tres copias del mismo acento.
    """
    # Los dos ángulos van en grados en el JSON (es lo legible en Ajustes) y aquí en
    # vueltas de la rueda, que es la unidad de `colorsys`.
    separacion = PARAMETROS["separacionTono"] / 360
    giro_analogo = PARAMETROS["giroAnalogo"] / 360
    elegidos: list[tuple[int, int, int]] = []
    tonos: list[float] = []
    for rgb in candidatos(ruta):
        h, _, _ = colorsys.rgb_to_hsv(*(c / 255 for c in rgb))
        if all(distancia_tono(h, t) >= separacion for t in tonos):
            elegidos.append(rgb)
            tonos.append(h)
            if len(elegidos) == cuantos:
                return elegidos

    if not elegidos:
        raise SinAcento("fondo sin color del que sacar un acento")

    # El giro alterna de signo para que los derivados caigan a lado y lado del
    # principal en la rueda, en vez de amontonarse todos hacia el mismo sitio.
    h, s, v = colorsys.rgb_to_hsv(*(c / 255 for c in elegidos[0]))
    giros = [giro_analogo, -giro_analogo, 2 * giro_analogo]
    while len(elegidos) < cuantos:
        giro = giros[len(elegidos) - 1]
        elegidos.append(tuple(round(c * 255) for c in colorsys.hsv_to_rgb((h + giro) % 1.0, s, v)))
    return elegidos


def corregir(rgb: tuple[int, int, int], fondo: tuple[int, int, int]) -> tuple[int, int, int]:
    """Sube el color hasta que se lea sobre `fondo` (la barra), conservando su TONO."""
    h, s, v = colorsys.rgb_to_hsv(*(c / 255 for c in rgb))
    # El tono es lo único intocable: es lo que ata el acento al fondo. Saturación
    # y luminosidad son negociables porque de ellas depende que se vea.
    s = min(max(s, PARAMETROS["satMin"]), PARAMETROS["satMax"])
    v = max(v, PARAMETROS["valMin"])
    contraste_min = PARAMETROS["contrasteMin"]

    def a_rgb(h: float, s: float, v: float) -> tuple[int, int, int]:
        return tuple(round(c * 255) for c in colorsys.hsv_to_rgb(h, s, v))

    # Primero se sube el brillo, que es lo que menos desvirtúa el tono.
    while v < 1.0 and contraste(a_rgb(h, s, v), fondo) < contraste_min:
        v = min(1.0, v + 0.02)
    # Y solo si con v=1 sigue sin llegar (azules y rojos puros, que son oscuros por
    # naturaleza) se lava la saturación: mejor un acento pastel que uno ilegible.
    while s > PARAMETROS["satMinLavado"] and contraste(a_rgb(h, s, v), fondo) < contraste_min:
        s -= 0.02

    return a_rgb(h, s, v)


def hexa(rgb: tuple[int, int, int]) -> str:
    return "#%02x%02x%02x" % rgb


def fondo_de_argumentos(argv: list[str]) -> tuple[int, int, int]:
    """El fondo de la barra de `--fondo-barra=#rrggbb`, o el de fábrica si no viene.

    Un valor MAL FORMADO no cae al de fábrica: es un fallo de quien llama, y medir
    el contraste contra el fondo equivocado en silencio es justo el bug que esta
    opción arregla. Sale por el camino de error (rc 1 + motivo en stderr).
    """
    for arg in argv:
        if arg.startswith(OPCION_FONDO_BARRA):
            valor = arg[len(OPCION_FONDO_BARRA):]
            if len(valor) != 7 or valor[0] != "#":
                raise ValueError(f"--fondo-barra espera #rrggbb, no {valor!r}")
            return (int(valor[1:3], 16), int(valor[3:5], 16), int(valor[5:7], 16))
    return FONDO_BARRA_DEFECTO


def main(argv: list[str]) -> int:
    args = [a for a in argv[1:] if not a.startswith("--")]
    if not args:
        return 1
    try:
        fondo = fondo_de_argumentos(argv[1:])
        cargar_parametros(argv[1:])
        brutos = paleta(args[0])
    except SinAcento:
        print(MARCA_SIN_ACENTO, file=sys.stderr)
        return 1
    except Exception as error:
        # El motivo va a stderr: es lo que `acento.ts` deja en `acento-estado.json`.
        # La marca se retira por si apareciera en el error de una ruta; solo el
        # mensaje exacto `sin-acento` debe tratarse como resultado cacheable.
        motivo = f"{type(error).__name__}: {error}".replace(MARCA_SIN_ACENTO, "sin_acento")
        print(motivo, file=sys.stderr)
        return 1
    print(json.dumps({
        "acentos": [hexa(corregir(rgb, fondo)) for rgb in brutos],
        "brutos": [hexa(rgb) for rgb in brutos],
    }))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
