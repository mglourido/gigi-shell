/**
 * Las filas `[desde, hasta)` a la vista más una página por cada lado, para que al desplazar la imagen
 * ya esté. Todas las filas miden lo mismo; sin tamaño repartido todavía no toca ninguna.
 */
export function rangoEnVista(valor: number, pagina: number, total: number, cantidad: number): [number, number] {
  if (cantidad <= 0 || pagina <= 0 || total <= 0) return [0, 0]
  const alto = total / cantidad
  return [
    Math.min(cantidad, Math.max(0, Math.floor((valor - pagina) / alto))),
    Math.min(cantidad, Math.max(0, Math.ceil((valor + 2 * pagina) / alto))),
  ]
}
