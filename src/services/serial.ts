import type { Esp32HardwareMessage } from '../types/dashboard'

export interface SerialPortInfo {
  usbVendorId?: number
  usbProductId?: number
}

export interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null
  writable: WritableStream<Uint8Array> | null
  open: (options: { baudRate: number; dataBits: number; stopBits: number; parity: 'none' }) => Promise<void>
  close: () => Promise<void>
  getInfo?: () => SerialPortInfo
}

export interface SerialApiLike {
  requestPort: () => Promise<SerialPortLike>
  getPorts: () => Promise<SerialPortLike[]>
  addEventListener?: (type: string, listener: (event: Event & { target?: unknown }) => void) => void
  removeEventListener?: (type: string, listener: (event: Event & { target?: unknown }) => void) => void
}

let fallbackEventCounter = 1

export function isWebSerialSupported() {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

export function getSerialApi(): SerialApiLike | null {
  if (!isWebSerialSupported()) return null
  return (navigator as Navigator & { serial: SerialApiLike }).serial
}

export function formatSerialLabel(port: SerialPortLike): string {
  const info = port.getInfo?.()
  const vid = info?.usbVendorId
  const pid = info?.usbProductId
  if (!vid) return 'ESP32 USB Serial'

  const hexVid = vid.toString(16).toUpperCase().padStart(4, '0')
  const hexPid = (pid ?? 0).toString(16).toUpperCase().padStart(4, '0')
  if (vid === 0x303a) return `ESP32-S3 Native USB (${hexVid}:${hexPid})`
  if (vid === 0x10c4) return `ESP32 CP210x UART (${hexVid}:${hexPid})`
  if (vid === 0x1a86) return `ESP32 CH340 UART (${hexVid}:${hexPid})`
  if (vid === 0x0403) return `ESP32 FTDI UART (${hexVid}:${hexPid})`
  return `USB Serial (${hexVid}:${hexPid})`
}

function toBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value
  if (value === 1 || value === 'true' || value === '1') return true
  if (value === 0 || value === 'false' || value === '0') return false
  return fallback
}

export function parseEsp32Line(line: string): Esp32HardwareMessage | null {
  const trimmed = line.trim()
  const jsonStart = trimmed.indexOf('{')
  const jsonEnd = trimmed.lastIndexOf('}')
  if (jsonStart < 0 || jsonEnd < jsonStart) return null

  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>
  } catch {
    throw new Error('ESP32 sent invalid JSON')
  }

  const rawDeviceId = typeof parsed.deviceId === 'string' ? parsed.deviceId.trim() : 'ESP32-USB-SERIAL'
  if (!rawDeviceId) throw new Error('Device ID cannot be empty')

  const rawClassroomId = parsed.classroomId === undefined ? 1 : Number(parsed.classroomId)
  if (!Number.isInteger(rawClassroomId) || rawClassroomId <= 0) {
    throw new Error('classroomId must be a positive integer')
  }

  const rawEventId = parsed.eventId === undefined || parsed.eventId === null
    ? `esp32-${Date.now()}-${fallbackEventCounter++}`
    : String(parsed.eventId).trim()
  if (!rawEventId) {
    throw new Error('eventId cannot be empty')
  }

  const rawEventType = typeof parsed.eventType === 'string'
    ? parsed.eventType.trim().toUpperCase()
    : 'HEARTBEAT'
  const normalizedEventType = rawEventType === 'STATUS' ? 'HEARTBEAT' : rawEventType
  if (!['ENTRY', 'EXIT', 'HEARTBEAT'].includes(normalizedEventType)) {
    throw new Error('eventType must be ENTRY, EXIT, or HEARTBEAT')
  }

  const rawCount = parsed.studentCount ?? parsed.count ?? parsed.students
  const studentCount = Number(rawCount)
  if (!Number.isInteger(studentCount) || studentCount < 0 || studentCount > 60) {
    throw new Error('studentCount must be an integer between 0 and 60')
  }

  const sensor1 = toBoolean(parsed.sensor1, false)
  const sensor2 = toBoolean(parsed.sensor2, false)

  return {
    deviceId: rawDeviceId,
    classroomId: rawClassroomId,
    eventId: rawEventId,
    eventType: normalizedEventType as Esp32HardwareMessage['eventType'],
    studentCount,
    sensor1,
    sensor2,
    receivedAt: new Date().toISOString(),
  }
}
