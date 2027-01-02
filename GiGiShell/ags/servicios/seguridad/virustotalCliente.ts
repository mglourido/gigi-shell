import { curlSecreto } from "../../utilidades/curlSecreto.ts"

/** El archivo de prueba EICAR: VirusTotal lo conoce siempre. */
const CONOCIDO = "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f"
const URL_PRUEBA = `https://www.virustotal.com/api/v3/files/${CONOCIDO}`

/** Devuelve el estado HTTP, o 0 cuando curl no pudo completar la petición. */
export async function probarClave(clave: string): Promise<number> {
  try {
    const salida = await curlSecreto([
      "-q", "-s", "--proto", "=https", "--connect-timeout", "5", "--max-time", "20",
      "-o", "/dev/null", "-w", "%{http_code}", URL_PRUEBA,
    ], [], [`x-apikey: ${clave}`])
    return Number(salida) || 0
  } catch {
    return 0
  }
}
