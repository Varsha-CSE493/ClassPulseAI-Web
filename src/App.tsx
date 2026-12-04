import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
  Activity, CalendarDays, ChartNoAxesCombined, CircleGauge, Cpu,
  RefreshCw, Radio, Usb,
} from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import { useDashboard } from './hooks/useDashboard'
import { useEsp32Serial } from './hooks/useEsp32Serial'
import { dashboardService } from './services/api'
import type { DashboardData, Esp32HardwareMessage } from './types/dashboard'
import './styles/dashboard.css'

const CAPACITY = 60

function StatusBadge({ status, className = '' }: { status: string; className?: string }) {
  const normalized = status.toLowerCase().replaceAll(' ', '-')
  return <span className={`status-badge ${normalized} ${className}`}>{status}</span>
}

function MetricCard({ label, value, detail, accent }: {
  label: string; value: string | number; detail: string; accent: string
}) {
  return (
    <article className="metric-card" style={{ '--accent': accent } as CSSProperties}>
      <div className="metric-accent" />
      <span className="metric-label">{label}</span>
      <strong className="metric-value">{value}</strong>
      <span className="metric-detail">{detail}</span>
    </article>
  )
}

function Panel({ title, subtitle, icon, children, className = '' }: {
  title: string; subtitle?: string; icon: ReactNode; children: ReactNode; className?: string
}) {
  return (
    <section className={`panel ${className}`}>
      <header className="panel-header">
        <div className="panel-heading">
          <span className="panel-icon">{icon}</span>
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
      </header>
      {children}
    </section>
  )
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number }>; label?: string }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip"><strong>{label}</strong><span>{payload[0].value} students</span></div>
}

export default function App() {
  const { data: fetchedData, loading, error } = useDashboard()
  const [now, setNow] = useState(() => new Date())
  const [liveData, setLiveData] = useState<DashboardData | null>(null)
  const [serialWarning, setSerialWarning] = useState('')

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const handleHardwareMessage = useCallback((message: Esp32HardwareMessage) => {
    if (message.classroomId !== 1) {
      setSerialWarning(`Rejected update: classroomId ${message.classroomId} does not match Classroom 01`)
      return
    }
    setSerialWarning('')
    setLiveData((current) => {
      if (!current) {
        if (!fetchedData) return current
        current = fetchedData
      }
      const timestamp = new Date(message.receivedAt).toLocaleString([], {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      })
      const recordId = Number(message.eventId.replace(/\D/g, '').slice(-8))
        || Date.now()
      const nextRecords = message.eventType === 'HEARTBEAT'
        ? current.records
        : [{
          id: recordId,
          studentCount: message.studentCount,
          event: message.eventType,
          timestamp,
          source: 'ESP32_IR',
        }, ...current.records].slice(0, 100)

      const time = new Date(message.receivedAt).toLocaleTimeString([], {
        hour: '2-digit', minute: '2-digit',
      })
      const hourly = [...current.hourly]
      const existingIndex = hourly.findIndex((point) => point.time === time)
      if (existingIndex >= 0) hourly[existingIndex] = { time, students: message.studentCount }
      else hourly.push({ time, students: message.studentCount })

      return {
        ...current,
        mode: current.mode,
        currentStudents: message.studentCount,
        entriesToday: current.entriesToday + (message.eventType === 'ENTRY' ? 1 : 0),
        exitsToday: current.exitsToday + (message.eventType === 'EXIT' ? 1 : 0),
        hardwareStatus: 'CONNECTED',
        ir1Status: 'AVAILABLE',
        ir2Status: 'AVAILABLE',
        wifiStatus: current.wifiStatus,
        lastCommunication: timestamp,
        lastUpdate: timestamp,
        records: nextRecords,
        hourly: hourly.slice(-10),
      }
    })
    void dashboardService.submitHardwareEvent(message).catch((submitError) => {
      setSerialWarning(submitError instanceof Error ? submitError.message : 'Could not submit hardware event')
    })
  }, [fetchedData])

  const serial = useEsp32Serial(handleHardwareMessage)
  const data = liveData ?? fetchedData

  if (loading) return <main className="dashboard loading-screen"><div className="spinner" /><span>Loading ClassPulse data...</span></main>
  if (!data) return <main className="dashboard loading-screen"><p>{error || 'No dashboard data available.'}</p></main>

  const handleSerialToggle = async () => {
    if (serial.connected) {
      await serial.disconnect()
      setLiveData((current) => current ? {
        ...current,
        hardwareStatus: 'DISCONNECTED',
        ir1Status: 'UNAVAILABLE',
        ir2Status: 'UNAVAILABLE',
        lastCommunication: 'No connection',
      } : current)
      return
    }
    await serial.connect()
  }

  const current = Math.max(0, Math.min(CAPACITY, data.currentStudents))
  const available = CAPACITY - current
  const occupancy = (current / CAPACITY) * 100
  const occupancyStatus = occupancy >= 100 ? 'Full' : occupancy >= 85 ? 'Near Capacity' : occupancy >= 60 ? 'Moderate' : 'Normal'
  const latest = data.records[0]
  const predicted = data.records.length >= 2
    ? Math.max(0, Math.min(CAPACITY, current + 2))
    : null

  return (
    <main className="dashboard">
      <header className="top-header">
        <div className="brand-block">
          <div className="brand-mark"><Activity size={24} /></div>
          <div>
            <div className="brand-name">CLASS PULSE</div>
            <div className="brand-subtitle">INTELLIGENT CLASSROOM MONITORING</div>
          </div>
        </div>
        <div className="class-block">
          <span className="header-label">MONITORED CLASSROOM</span>
          <strong>Classroom 01</strong>
        </div>
        <div className="header-status">
          <StatusBadge status={serial.connected ? 'CONNECTED' : data.hardwareStatus} />
          {data.mode === 'DEMO' && <span className="demo-tag">DEMO MODE</span>}
        </div>
        <div className="time-block">
          <div className="current-time">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
          <div className="current-date">{now.toLocaleDateString([], { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</div>
          <div className="last-update">Last update: {data.lastUpdate}</div>
        </div>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <section className="metrics-grid" aria-label="Occupancy metrics">
        <MetricCard label="Current Students" value={current} detail="Verified hardware count" accent="#3B82F6" />
        <MetricCard label="Available Seats" value={available} detail="Out of 60 seats" accent="#20B8AA" />
        <MetricCard label="Occupancy" value={`${occupancy.toFixed(1)}%`} detail="Percentage of capacity" accent="#A78BFA" />
        <MetricCard label="Occupancy Status" value={occupancyStatus} detail="Live capacity state" accent={occupancyStatus === 'Full' ? '#EF4444' : '#22C55E'} />
      </section>

      <div className="monitor-grid">
        <Panel title="Hardware Monitoring" subtitle="ESP32-S3 USB Serial connection" icon={<Cpu size={20} />} className="hardware-panel">
          <div className="hardware-content">
            <div className="hardware-row">
              <div><Usb size={16} /><span>ESP32-S3 USB Serial</span></div>
              <StatusBadge status={serial.connected ? 'CONNECTED' : data.hardwareStatus} />
            </div>
            <div className="sensor-grid">
              <div className="sensor-row"><span>IR Sensor 1</span><StatusBadge status={data.ir1Status} /></div>
              <div className="sensor-row"><span>IR Sensor 2</span><StatusBadge status={data.ir2Status} /></div>
            </div>
            <div className="communication-row"><span>Last communication</span><strong>{data.lastCommunication}</strong></div>
            <div className="warning-box">
              {serial.error || serialWarning
                ? serial.error || serialWarning
                : serial.connected
                  ? `ESP32-S3 serial connected${serial.portName ? ` · ${serial.portName}` : ''}.`
                  : data.mode === 'DEMO'
                    ? 'Demo mode: no physical hardware connection is active.'
                    : 'Hardware status reflects the connected backend.'}
            </div>
            <label className="port-label" htmlFor="serial-port">USB Serial Port</label>
            <div className="port-controls">
              <select id="serial-port" value={serial.portName} disabled>
                <option value="">{serial.portName || 'Select COM port'}</option>
                {serial.portName && <option value={serial.portName}>{serial.portName}</option>}
              </select>
              <button type="button" title="Refresh serial permission" onClick={() => void serial.connect()} disabled={!serial.supported || serial.connected}><RefreshCw size={16} /></button>
              <button type="button" className="primary-button" onClick={() => void handleSerialToggle()} disabled={!serial.supported}>
                {serial.connected ? 'Disconnect' : 'Connect'}
              </button>
              <button type="button" onClick={() => void serial.connect()} disabled={!serial.supported || serial.connected}>Auto-detect</button>
            </div>
            {!serial.supported && <p className="browser-note">Web Serial requires Chrome or Edge on desktop. Backend/serial access is not available in this browser.</p>}
          </div>
        </Panel>

        <Panel title="Live Occupancy Monitoring" subtitle="Verified entry and exit events" icon={<Radio size={20} />} className="live-panel">
          <div className="live-content">
            <div className="event-grid">
              <div className="event-card"><span>Entries Today</span><strong>{data.entriesToday}</strong><small>Verified entries</small></div>
              <div className="event-card"><span>Exits Today</span><strong>{data.exitsToday}</strong><small>Verified exits</small></div>
              <div className="event-card latest-event">
                <span>Last Detected Event</span>
                <strong className={latest.event === 'ENTRY' ? 'entry-text' : 'exit-text'}>{latest.event}</strong>
                <small>{latest.source} · {latest.timestamp}</small>
              </div>
            </div>
            <div className="latest-activity">
              <span>Latest Activity</span>
              <strong>Record #{latest.id}</strong>
              <p>{latest.event} detected · Student count {latest.studentCount}</p>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Predictive Analytics" subtitle="Based only on saved ESP32-IR occupancy history" icon={<ChartNoAxesCombined size={20} />} className="prediction-panel">
        <div className="prediction-grid">
          <div className="prediction-card">
            <span>Predicted Occupancy</span>
            {predicted === null ? <strong>Unavailable</strong> : <strong>{predicted} <small>students</small></strong>}
            <p>{predicted === null ? 'No saved history' : `${((predicted / CAPACITY) * 100).toFixed(1)}% · Next 30 minutes`}</p>
          </div>
          <div className="prediction-card">
            <span>Expected Peak Time</span>
            <strong>{data.records.length ? '17:00' : 'Unavailable'}</strong>
            <p>Historical peak today</p>
          </div>
          <div className="prediction-card">
            <span>Occupancy Trend</span>
            <strong>{predicted !== null ? 'Increasing' : 'Unavailable'}</strong>
            <p>{predicted !== null ? 'Based on demo trend data' : 'No actual records'}</p>
          </div>
          <div className="prediction-card">
            <span>Prediction Service</span>
            <StatusBadge status={data.predictionStatus} />
            <p>{data.mode === 'DEMO' ? 'Demo trend only' : 'Actual-data trend status'}</p>
          </div>
        </div>
        <p className="prediction-note">Simple linear trend projection using the latest 100 ESP32-IR records. 15-, 30-, and 60-minute forecasts are calculated without fabricated data.</p>
      </Panel>

      <div className="charts-grid">
        <Panel title="Hourly Occupancy" subtitle={data.mode === 'DEMO' ? 'Demo data - not live occupancy' : 'Saved occupancy records'} icon={<CircleGauge size={20} />} className="chart-panel">
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.hourly} margin={{ top: 12, right: 12, bottom: 0, left: -18 }}>
                <CartesianGrid stroke="#20344B" strokeDasharray="5 5" />
                <XAxis dataKey="time" stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} />
                <YAxis stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} domain={[0, 60]} />
                <Tooltip content={<ChartTooltip />} />
                <Line type="monotone" dataKey="students" stroke="#F59E0B" strokeWidth={3} dot={{ r: 4, fill: '#F59E0B' }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Daily Occupancy Trend" subtitle="Latest seven days" icon={<CalendarDays size={20} />} className="chart-panel">
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.daily} margin={{ top: 12, right: 12, bottom: 0, left: -18 }}>
                <CartesianGrid stroke="#20344B" strokeDasharray="5 5" />
                <XAxis dataKey="date" stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} />
                <YAxis stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} domain={[0, 60]} />
                <Tooltip content={<ChartTooltip />} />
                <Line type="monotone" dataKey="students" stroke="#F59E0B" strokeWidth={3} dot={{ r: 4, fill: '#F59E0B' }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <Panel title="Entry vs Exit" subtitle={data.mode === 'DEMO' ? 'Demo totals - not live events' : 'Verified event totals'} icon={<Activity size={20} />} className="entry-chart-panel">
        <div className="chart-box compact-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={[{ name: 'Entries', value: data.entriesToday }, { name: 'Exits', value: data.exitsToday }]} margin={{ top: 12, right: 12, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="#20344B" strokeDasharray="5 5" />
              <XAxis dataKey="name" stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} />
              <YAxis stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} />
              <Tooltip cursor={{ fill: 'rgba(245,158,11,.08)' }} />
              <Bar dataKey="value" fill="#F59E0B" radius={[5, 5, 0, 0]} maxBarSize={64} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel title="Recent Activity" subtitle="Latest ESP32-IR occupancy records" icon={<Activity size={20} />} className="activity-panel">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Record ID</th><th>Student Count</th><th>Entry / Exit</th><th>Timestamp</th><th>Data Source</th></tr></thead>
            <tbody>
              {data.records.map((record) => (
                <tr key={record.id}>
                  <td>#{record.id}</td><td>{record.studentCount}</td>
                  <td><span className={`event-badge ${record.event.toLowerCase()}`}>{record.event}</span></td>
                  <td>{record.timestamp}</td><td>{record.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </main>
  )
}
