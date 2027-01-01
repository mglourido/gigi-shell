// Velocidad de red que pintan el tile y la fila conectada del menú Wi-Fi: un solo estado y un solo muestreo.
import { createState } from "ags"
import { quickSettingsVisible } from "../../estado/shell"
import { observarVelocidadRed } from "../../servicios/red/muestreoVelocidad"

const [netSpeed, setNetSpeed] = createState({ up: "0B", down: "0B" })
export { netSpeed }
let dejarVelocidadRed: (() => void) | null = null

// El muestreo solo corre mientras QS está abierto: un timer eterno despertaría la CPU cada segundo.
// OJO: el callback de subscribe en gnim se invoca SIN argumentos, hay que leer
// .get() dentro (no `subscribe((v) => …)`, que daría v === undefined siempre).
quickSettingsVisible.subscribe(() => {
  if (quickSettingsVisible.get()) {
    dejarVelocidadRed ??= observarVelocidadRed(setNetSpeed)
  } else if (dejarVelocidadRed) {
    dejarVelocidadRed()
    dejarVelocidadRed = null
    setNetSpeed({ up: "0B", down: "0B" })
  }
})
