import { execAsync } from "ags/process"

/** AGS puede lanzar al construir el subproceso. El llamante recibe siempre una promesa. */
export async function ejecutar(argumentos: string[]): Promise<string> {
  return execAsync(argumentos)
}
