import { ejecutar } from "../../utilidades/ejecutar"

export const apagarHyprsunset = () => {
  void ejecutar(["pkill", "-HUP", "-x", "hyprsunset"]).catch(() => {})
}

export const iniciarHyprsunset = (temperatura: number, gamma: number) => {
  void ejecutar(["bash", "-c", `pkill -HUP -x hyprsunset; hyprsunset -t ${temperatura} -g ${gamma} &`]).catch(() => {})
}

export const ajustarTemperatura = (temperatura: number) => {
  void ejecutar(["hyprctl", "hyprsunset", "temperature", String(temperatura)]).catch(() => {})
}

export const ajustarGamma = (gamma: number) => {
  void ejecutar(["hyprctl", "hyprsunset", "gamma", String(gamma)]).catch(() => {})
}
