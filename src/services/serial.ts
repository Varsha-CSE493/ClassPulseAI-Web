import type { Esp32HardwareMessage } from '../types/dashboard'

interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null
  open: (options: { baudRate: number; dataBits: number; stopBits: number; parity: 'none' }) => Promise<void>
  close: () => Promise<void>
}

interface SerialApiLike {
  requestPort: () => Promise<SerialPortLike>
  getPorts: () => Promise<SerialPortLike[]>
}

export function isWebSerialSupported() {
  return 'serial' in navigator
}

export function getSerialApi(): SerialApiLike | null {
  if (!isWebSerialSupported()) return null
  return (navigator as Navigator & { serial: SerialApiLike }).serial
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

  const deviceId = typeof parsed.deviceId === 'string' ? parsed.deviceId.trim() : ''
  if (!deviceId.toUpperCase().includes('ESP32')) throw new Error('Device ID is not an ESP32')
  if (!Number.isInteger(parsed.classroomId) || Number(parsed.classroomId) <= 0) {
    throw new Error('classroomId must be a positive integer')
  }
  if (typeof parsed.eventId !== 'string' || !parsed.eventId.trim()) {
    throw new Error('eventId is required')
  }
  const eventType = typeof parsed.eventType === 'string' ? parsed.eventType.toUpperCase() : ''
  if (!['ENTRY', 'EXIT', 'HEARTBEAT'].includes(eventType)) {
    throw new Error('eventType must be ENTRY, EXIT, or HEARTBEAT')
  }
  if (!Number.isInteger(parsed.studentCount)
    || Number(parsed.studentCount) < 0
    || Number(parsed.studentCount) > 60) {
    throw new Error('studentCount must be between 0 and 60')
  }
  if (typeof parsed.sensor1 !== 'boolean' || typeof parsed.sensor2 !== 'boolean') {
    throw new Error('sensor1 and sensor2 must be boolean values')
  }

  return {
    deviceId,
    classroomId: Number(parsed.classroomId),
    eventId: parsed.eventId,
    eventType: eventType as Esp32HardwareMessage['eventType'],
    studentCount: Number(parsed.studentCount),
    sensor1: parsed.sensor1,
    sensor2: parsed.sensor2,
    receivedAt: new Date().toISOString(),
  }
}
