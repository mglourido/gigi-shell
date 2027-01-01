# Con LC_ALL=C cada %XX representa un byte, también en rutas UTF-8.
function decodificar_ruta(uri, salida, hex, digitos, byte) {
    sub(/^file:\/\//, "", uri)
    digitos = "0123456789abcdef"
    while (match(uri, /%[0-9A-Fa-f][0-9A-Fa-f]/)) {
        hex = tolower(substr(uri, RSTART + 1, 2))
        if (hex == "00") return ""
        byte = (index(digitos, substr(hex, 1, 1)) - 1) * 16
        byte += index(digitos, substr(hex, 2, 1)) - 1
        salida = salida substr(uri, 1, RSTART - 1) sprintf("%c", byte)
        uri = substr(uri, RSTART + 3)
    }
    return salida uri
}

function ruta_de(texto) {
    return texto ~ /^file:\/\// ? decodificar_ruta(texto) : texto
}

{
    identificador = $1
    sub(/^[^\t]*\t/, "", $0)
    texto = $0
    # Tras un NUL rofi lee opciones de la fila (icono incluido): fuera.
    gsub(sprintf("%c", 0), "", texto)
    minusculas = tolower(texto)
    es_imagen_binaria = texto ~ /\[\[ binary data .* (png|jpe?g|webp|gif|bmp|tiff) [0-9]+x[0-9]+ \]\]$/
    es_ruta_imagen = minusculas ~ /^(file:\/\/|\/).+\.(png|jpe?g|webp|gif|bmp|tiff)([?#].*)?$/

    if (es_imagen_binaria) {
        printf "%s\t%d%cicon%c%s\n", identificador, NR, 0, 31, "thumbnail://cliphist:" identificador
    } else if (es_ruta_imagen && (ruta = ruta_de(texto)) != "" && ruta !~ /["\\[:cntrl:]]/) {
        # Rofi mete esta ruta en --preview-cmd SIN escapar y luego la parte en argumentos: con
        # una comilla, un texto copiado elegiría dónde se escribe la miniatura; con un salto
        # de línea, partiría la fila.
        printf "%s\t%d %s%cicon%c%s\n", identificador, NR, texto, 0, 31, "thumbnail://" ruta
    } else {
        print identificador "\t" NR " " texto
    }
}
