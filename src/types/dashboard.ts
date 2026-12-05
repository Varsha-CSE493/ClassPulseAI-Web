export type HardwareStatus =
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'UNAVAILABLE'
  | 'AWAITING DATA'
  | 'AVAILABLE'
  | 'TRIGGERED'

export interface SerialLogEntry {
  id: string
  time: string
  direction: 'RX' | 'TX' | 'SYS'
  text: string
}

export interface Esp32HardwareMessage {
  deviceId: string
  classroomId: number
  eventId: string
  hasExplicitEventId?: boolean
  eventType: 'ENTRY' | 'EXIT' | 'HEARTBEAT'
  studentCount?: number
  sensor1: boolean
  sensor2: boolean
  receivedAt: string
}

export interface OccupancyRecord {
  id: number
  studentCount: number
  event: 'ENTRY' | 'EXIT' | 'SYNC'
  timestamp: string
  source: string
}

export interface HourlyPoint {
  time: string
  students: number
}

export interface DailyPoint {
  date: string
  students: number
}

export interface DashboardData {
  mode: 'DEMO' | 'LIVE'
  currentStudents: number
  entriesToday: number
  exitsToday: number
  hardwareStatus: HardwareStatus
  ir1Status: HardwareStatus
  ir2Status: HardwareStatus
  wifiStatus: 'CONNECTED' | 'DISCONNECTED' | 'UNAVAILABLE'
  mysqlStatus: 'CONNECTED' | 'DISCONNECTED'
  predictionStatus: 'AVAILABLE' | 'UNAVAILABLE'
  lastCommunication: string
  lastUpdate: string
  records: OccupancyRecord[]
  hourly: HourlyPoint[]
  daily: DailyPoint[]
}
