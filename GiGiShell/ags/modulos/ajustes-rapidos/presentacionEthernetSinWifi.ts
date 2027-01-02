import type { EstadoEthernet } from "../../servicios/red/estadoEthernet"

export interface PresentacionEthernetSinWifi {
  mostrarLista: boolean
  conexiones: EstadoEthernet["conectadas"]
  avisoVisible: boolean
  aviso: string
}

/** Estado visible del menú cuando no hay interfaz Wi-Fi. */
export function presentacionEthernetSinWifi(estado: EstadoEthernet): PresentacionEthernetSinWifi {
  let aviso: string
  if (estado.dispositivos === 0) aviso = "Este equipo no tiene red Wi-Fi ni Ethernet"
  else if (!estado.redHabilitada) aviso = "La red está desactivada"
  else if (estado.dispositivos === 1 && estado.conectadas.length === 1) {
    aviso = `Conectado por Ethernet a ${estado.conectadas[0].nombre}`
  } else {
    aviso = estado.dispositivos === 1 ? "El cable Ethernet no está conectado" : "Ninguna conexión Ethernet activa"
  }

  return {
    mostrarLista: estado.dispositivos > 1,
    conexiones: estado.redHabilitada ? estado.conectadas : [],
    avisoVisible: estado.dispositivos <= 1 || !estado.redHabilitada || estado.conectadas.length === 0,
    aviso,
  }
}
