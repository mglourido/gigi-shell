import { ejecutar } from "../../utilidades/ejecutar"
import { parseModetestCaps, parseEdidHdr } from "./caps"

export interface MonitorCaps { vrr: boolean; bitdepth10: boolean; hdr: boolean }

// Hyprland no expone vrr_capable, max bpc ni HDR. Leemos DRM y EDID del conector.
export async function detectarCapacidadesDrm(): Promise<Record<string, MonitorCaps> | null> {
  try {
    const salida = await ejecutar(["bash", "-c",
      'for c in /sys/class/drm/card[0-9]; do [ -e "$c/device/driver" ] && basename "$(readlink -f "$c/device/driver")"; done | sort -u',
    ])
    const drivers = salida.split("\n").map(d => d.trim()).filter(d => /^[a-zA-Z0-9_+-]+$/.test(d))
    if (drivers.length === 0) return null
    // Se conserva la salida de las GPU anteriores aunque el último driver falle.
    const comandos = drivers.map(d => `modetest -M ${d} -c 2>/dev/null`).join("; ") + "; true"
    const caps = parseModetestCaps(await ejecutar(["bash", "-c", comandos]))
    const edid = await ejecutar(["bash", "-c",
      'for e in /sys/class/drm/card*-*/edid; do [ -s "$e" ] || continue; ' +
      'conn=$(basename "$(dirname "$e")" | sed "s/^card[0-9]*-//"); echo "###EDID $conn"; ' +
      'edid-decode "$e" 2>/dev/null | grep -iE "HDR Static Metadata|SMPTE ST 2084|BT2020|Hybrid Log-Gamma"; done',
    ]).catch(() => "")
    const hdr = parseEdidHdr(edid)
    return Object.fromEntries(Object.entries(caps).map(([nombre, cap]) =>
      [nombre, { vrr: cap.vrr, bitdepth10: cap.bitdepth10, hdr: hdr.has(nombre) }],
    ))
  } catch {
    return null
  }
}
