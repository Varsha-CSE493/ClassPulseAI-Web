import type { DashboardData } from '../types/dashboard'

export const demoData: DashboardData = {
  mode: 'DEMO',
  currentStudents: 59,
  entriesToday: 128,
  exitsToday: 69,
  hardwareStatus: 'DISCONNECTED',
  ir1Status: 'AWAITING DATA',
  ir2Status: 'AWAITING DATA',
  wifiStatus: 'UNAVAILABLE',
  mysqlStatus: 'DISCONNECTED',
  predictionStatus: 'UNAVAILABLE',
  lastCommunication: 'No connection',
  lastUpdate: '04 Dec 2026, 05:31:41 PM',
  records: [
    { id: 5849, studentCount: 59, event: 'EXIT', timestamp: '04 Dec 2026, 05:31:41 PM', source: 'ESP32_IR' },
    { id: 5848, studentCount: 60, event: 'ENTRY', timestamp: '04 Dec 2026, 05:31:38 PM', source: 'ESP32_IR' },
    { id: 5847, studentCount: 59, event: 'EXIT', timestamp: '04 Dec 2026, 05:30:22 PM', source: 'ESP32_IR' },
    { id: 5846, studentCount: 60, event: 'ENTRY', timestamp: '04 Dec 2026, 05:29:58 PM', source: 'ESP32_IR' },
    { id: 5845, studentCount: 58, event: 'EXIT', timestamp: '04 Dec 2026, 05:28:14 PM', source: 'ESP32_IR' },
  ],
  hourly: [
    { time: '08:00', students: 8 }, { time: '09:00', students: 18 },
    { time: '10:00', students: 31 }, { time: '11:00', students: 43 },
    { time: '12:00', students: 38 }, { time: '13:00', students: 51 },
    { time: '14:00', students: 47 }, { time: '15:00', students: 56 },
    { time: '16:00', students: 59 }, { time: '17:00', students: 52 },
  ],
  daily: [
    { date: '29 Nov', students: 48 }, { date: '30 Nov', students: 52 },
    { date: '01 Dec', students: 45 }, { date: '02 Dec', students: 54 },
    { date: '03 Dec', students: 57 }, { date: '04 Dec', students: 59 },
  ],
}
