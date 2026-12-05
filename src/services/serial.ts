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
  setSignals?: (signals: { dataTerminalReady?: boolean; requestToSend?: boolean }) => Promise<void>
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
  if (value === 1 || value === '1') return true
  if (value === 0 || value === '0') return false
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (['true', 'high', 'triggered', 'detected', 'active', 'on'].includes(lower)) return true
    if (['false', 'low', 'clear', 'idle', 'inactive', 'off'].includes(lower)) return false
  }
  return fallback
}

function normalizeEventType(raw: unknown): Esp32HardwareMessage['eventType'] | null {
  if (typeof raw !== 'string') return null
  const upper = raw.trim().toUpperCase()
  if (['ENTRY', 'ENTER', 'ENTERED', 'IN', 'INC', 'INCREMENT'].includes(upper)) return 'ENTRY'
  if (['EXIT', 'LEAVE', 'EXITED', 'OUT', 'DEC', 'DECREMENT'].includes(upper)) return 'EXIT'
  if (['HEARTBEAT', 'STATUS', 'PING', 'SYNC', 'SENSOR', 'IDLE'].includes(upper)) return 'HEARTBEAT'
  return null
}

function parsePlainTextEsp32Line(trimmed: string): Esp32HardwareMessage | null {
  const upper = trimmed.toUpperCase()
  const hasEntry = /\b(ENTRY|ENTER|ENTERED|ENTERING|STUDENT[_\s]*IN|PERSON[_\s]*IN)\b/.test(upper)
  const hasExit = /\b(EXIT|EXITED|EXITING|LEAVE|LEFT|STUDENT[_\s]*OUT|PERSON[_\s]*OUT)\b/.test(upper)
  const countMatch = trimmed.match(/\b(?:student\s*count|total\s*students|current\s*students|students|occupancy|present|count|total)\s*[:=]\s*(-?\d+)/i)
  const ir1Trigger = /\b(?:ir\s*1|sensor\s*1)\s*[:=]?\s*(1|true|high|triggered|detected|active)\b/i.test(trimmed)
  const ir2Trigger = /\b(?:ir\s*2|sensor\s*2)\s*[:=]?\s*(1|true|high|triggered|detected|active)\b/i.test(trimmed)

  if (!hasEntry && !hasExit && !countMatch && !ir1Trigger && !ir2Trigger) {
    return null
  }

  let studentCount: number | undefined
  if (countMatch) {
    const parsedNum = Number(countMatch[1])
    if (Number.isFinite(parsedNum)) {
      studentCount = Math.max(0, Math.min(60, Math.round(parsedNum)))
    }
  }

  const eventType: Esp32HardwareMessage['eventType'] = hasEntry
    ? 'ENTRY'
    : hasExit
      ? 'EXIT'
      : 'HEARTBEAT'

  return {
    deviceId: 'ESP32-USB-SERIAL',
    classroomId: 1,
    eventId: `esp32-${Date.now()}-${fallbackEventCounter++}`,
    hasExplicitEventId: false,
    eventType,
    studentCount,
    sensor1: ir1Trigger,
    sensor2: ir2Trigger,
    receivedAt: new Date().toISOString(),
  }
}

export function parseEsp32Line(line: string): Esp32HardwareMessage | null {
  const trimmed = line.trim()
  if (!trimmed) return null

  const jsonStart = trimmed.indexOf('{')
  const jsonEnd = trimmed.lastIndexOf('}')
  if (jsonStart < 0 || jsonEnd < jsonStart) {
    return parsePlainTextEsp32Line(trimmed)
  }

  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>
  } catch {
    return parsePlainTextEsp32Line(trimmed)
  }

  const rawDevice = parsed.deviceId ?? parsed.device_id ?? parsed.device
  const rawDeviceId = typeof rawDevice === 'string' && rawDevice.trim()
    ? rawDevice.trim()
    : 'ESP32-USB-SERIAL'

  const rawClassroom = parsed.classroomId ?? parsed.classroom_id
  const rawClassroomId = rawClassroom === undefined ? 1 : Number(rawClassroom)
  if (!Number.isInteger(rawClassroomId) || rawClassroomId <= 0) {
    throw new Error('classroomId must be a positive integer')
  }

  const explicitEventId = parsed.eventId ?? parsed.event_id ?? parsed.id
  const hasExplicitEventId = explicitEventId !== undefined && explicitEventId !== null && String(explicitEventId).trim().length > 0
  const rawEventId = hasExplicitEventId
    ? String(explicitEventId).trim()
    : `esp32-${Date.now()}-${fallbackEventCounter++}`

  const rawEvent = parsed.eventType ?? parsed.event_type ?? parsed.event ?? parsed.type ?? parsed.action
  const normalizedEventType = rawEvent === undefined
    ? 'HEARTBEAT'
    : normalizeEventType(rawEvent)
  if (!normalizedEventType) {
    throw new Error('eventType must be ENTRY, EXIT, or HEARTBEAT')
  }

  const rawCount = parsed.studentCount ?? parsed.student_count ?? parsed.currentStudents ?? parsed.current_students ?? parsed.count ?? parsed.students ?? parsed.occupancy ?? parsed.present ?? parsed.total
  let studentCount: number | undefined
  if (rawCount !== undefined && rawCount !== null && rawCount !== '') {
    const parsedNum = Number(rawCount)
    if (!Number.isFinite(parsedNum) || parsedNum < 0) {
      throw new Error('studentCount must be a non-negative number')
    }
    studentCount = Math.max(0, Math.min(60, Math.round(parsedNum)))
  }

  const sensor1 = toBoolean(parsed.sensor1 ?? parsed.ir1 ?? parsed.ir_1 ?? parsed.sensor_1 ?? parsed.s1, false)
  const sensor2 = toBoolean(parsed.sensor2 ?? parsed.ir2 ?? parsed.ir_2 ?? parsed.sensor_2 ?? parsed.s2, false)

  return {
    deviceId: rawDeviceId,
    classroomId: rawClassroomId,
    eventId: rawEventId,
    hasExplicitEventId,
    eventType: normalizedEventType,
    studentCount,
    sensor1,
    sensor2,
    receivedAt: new Date().toISOString(),
  }
}
