import { execAsync } from "ags/process"

export async function cambiarConexionBluetooth(direccion: string, conectar: boolean): Promise<void> {
  await execAsync(["bluetoothctl", conectar ? "connect" : "disconnect", direccion])
}

export async function abrirGestorBluetooth(): Promise<void> {
  await execAsync(["blueman-manager"])
}
