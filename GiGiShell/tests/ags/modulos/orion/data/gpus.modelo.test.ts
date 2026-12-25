import { test } from "node:test"
import assert from "node:assert/strict"
import {
  repartirGpus, estaEnUso, usoDesdeReposo, formatearVram,
  VENDOR_AMD, VENDOR_INTEL, VENDOR_NVIDIA, type GpuDetectada,
} from "../../../../../ags/modulos/orion/data/gpus.modelo.ts"

const gpu = (pci: string, vendor: string, driver: string, vramGiB: number | null = null): GpuDetectada => ({
  ruta: `/sys/bus/pci/devices/${pci}`, pci, vendor, driver, vramTotal: vramGiB === null ? null : vramGiB * 1024 ** 3,
})

test("sobremesa con una AMD dedicada sola: dedicada, sin integrada", () => {
  const r = repartirGpus([gpu("0000:03:00.0", VENDOR_AMD, "amdgpu", 16)])
  assert.equal(r.integrada, null)
  assert.equal(r.dedicada?.pci, "0000:03:00.0")
})

test("portátil Intel + NVIDIA", () => {
  const r = repartirGpus([gpu("0000:00:02.0", VENDOR_INTEL, "i915"), gpu("0000:01:00.0", VENDOR_NVIDIA, "nvidia")])
  assert.equal(r.integrada?.driver, "i915")
  assert.equal(r.dedicada?.driver, "nvidia")
})

test("portátil Ryzen + NVIDIA: la AMD es la integrada", () => {
  const r = repartirGpus([gpu("0000:05:00.0", VENDOR_AMD, "amdgpu", 0.5), gpu("0000:01:00.0", VENDOR_NVIDIA, "nvidia")])
  assert.equal(r.integrada?.vendor, VENDOR_AMD)
  assert.equal(r.dedicada?.vendor, VENDOR_NVIDIA)
})

test("Intel + AMD dedicada; dos AMD por VRAM; APU sola", () => {
  const ia = repartirGpus([gpu("0000:00:02.0", VENDOR_INTEL, "xe"), gpu("0000:03:00.0", VENDOR_AMD, "amdgpu", 8)])
  assert.deepEqual([ia.integrada?.driver, ia.dedicada?.driver], ["xe", "amdgpu"])
  const dos = repartirGpus([gpu("0000:03:00.0", VENDOR_AMD, "amdgpu", 16), gpu("0000:07:00.0", VENDOR_AMD, "amdgpu", 2)])
  assert.deepEqual([dos.integrada?.pci, dos.dedicada?.pci], ["0000:07:00.0", "0000:03:00.0"])
  const apu = repartirGpus([gpu("0000:05:00.0", VENDOR_AMD, "amdgpu", 0.5)])
  assert.equal(apu.integrada?.pci, "0000:05:00.0")
})

test("sin driver legible no se mide (nouveau, sin driver)", () => {
  const r = repartirGpus([gpu("0000:01:00.0", VENDOR_NVIDIA, "nouveau"), gpu("0000:00:02.0", VENDOR_INTEL, "")])
  assert.deepEqual([r.integrada, r.dedicada], [null, null])
})

test("runtime PM: suspendida no está en uso; ilegible o unsupported, sí", () => {
  assert.equal(estaEnUso("suspended"), false)
  assert.equal(estaEnUso("suspending\n"), false)
  assert.equal(estaEnUso("active"), true)
  assert.equal(estaEnUso("unsupported"), true)
  assert.equal(estaEnUso(null), true)
})

test("uso por residencia en reposo", () => {
  assert.equal(usoDesdeReposo(500, -1, 1000), 0)
  assert.equal(usoDesdeReposo(1250, 1000, 1000), 75)
  assert.equal(usoDesdeReposo(3000, 1000, 1000), 0)
  assert.equal(formatearVram(512), "512M")
  assert.equal(formatearVram(3482), "3.4G")
})
