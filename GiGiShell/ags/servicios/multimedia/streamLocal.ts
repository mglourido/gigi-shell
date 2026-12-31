import { execAsync } from "ags/process"
import type { PropsAudio } from "./identidadApps.ts"
import { streamEsDeReproductor, type IdentidadReproductor } from "./streamDeReproductor.ts"

interface NodoPipeWire {
  info?: { props?: PropsAudio; state?: string }
}

/** Ante un fallo de PipeWire, conserva la acción local del reproductor. */
export async function suenaStreamLocal(reproductor: IdentidadReproductor): Promise<boolean> {
  try {
    const nodos: NodoPipeWire[] = JSON.parse(await execAsync(["pw-dump"]))
    return nodos.some((nodo) => {
      const props = nodo?.info?.props
      return nodo?.info?.state === "running"
        && props?.["media.class"] === "Stream/Output/Audio"
        && streamEsDeReproductor(props, reproductor)
    })
  } catch {
    return true
  }
}
