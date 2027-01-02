import GLib from "gi://GLib"
import { saveJsonAsync } from "../almacenamiento/json"
import { rutaConfig } from "../almacenamiento/rutas.ts"

const FICHERO = rutaConfig("virustotal-creds.json")

/** Consulta y modificación del archivo que consume gigishell-eventd. */
export function hayClave(): boolean {
  return GLib.file_test(FICHERO, GLib.FileTest.EXISTS)
}

export function guardarCredencial(clave: string): Promise<boolean> {
  return new Promise((resolver) =>
    saveJsonAsync(FICHERO, { api_key: clave }, "virustotal-creds", 0o600, resolver))
}

export function quitarCredencial(): void {
  GLib.unlink(FICHERO)
}
