import { demoData } from '../data/demoData'
import type { DashboardData } from '../types/dashboard'
import type { Esp32HardwareMessage } from '../types/dashboard'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''
const API_MODE = (import.meta.env.VITE_API_MODE as string | undefined) ?? 'demo'

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`)
  if (!response.ok) throw new Error(`Request failed: ${response.status}`)
  return response.json() as Promise<T>
}

export const dashboardService = {
  async getDashboard(): Promise<DashboardData> {
    if (API_MODE !== 'live') return demoData
    return getJson<DashboardData>('/api/occupancy')
  },
  async getPorts(): Promise<string[]> {
    if (API_MODE !== 'live') return []
    return getJson<string[]>('/api/hardware/ports')
  },
  async getSystemStatus() {
    if (API_MODE !== 'live') return null
    return getJson('/api/system/status')
  },
  async submitHardwareEvent(message: Esp32HardwareMessage): Promise<unknown> {
    if (API_MODE !== 'live') return null
    const response = await fetch(`${API_BASE_URL}/api/hardware/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        classroomId: message.classroomId,
        eventId: message.eventId,
        eventType: message.eventType,
        studentCount: message.studentCount,
        sensor1: message.sensor1,
        sensor2: message.sensor2,
        deviceId: message.deviceId,
      }),
    })
    if (!response.ok) throw new Error(`Hardware event rejected: ${response.status}`)
    return response.json().catch(() => null)
  },
}
