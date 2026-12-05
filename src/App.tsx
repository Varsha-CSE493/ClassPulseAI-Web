import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import {
  Activity, ArrowDownLeft, ArrowUpRight, CalendarDays, ChartNoAxesCombined,
  CircleGauge, Cpu, Radio, RefreshCw, RotateCcw, Send, Terminal, Usb,
} from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import { useDashboard } from './hooks/useDashboard'
import { useEsp32Serial } from './hooks/useEsp32Serial'
import { dashboardService } from './services/api'
import type { DashboardData, Esp32HardwareMessage, OccupancyRecord } from './types/dashboard'
import './styles/dashboard.css'

const CAPACITY = 60

function getTodayKey() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function getStorageKey() {
  return `classpulse_live_session_${getTodayKey()}`
}

function formatTimestamp(date: Date) {
  return date.toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function formatTimeLabel(date: Date) {
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatDayLabel(date: Date) {
  return date.toLocaleDateString([], {
    day: '2-digit',
    month: 'short',
  })
}

function createEmptyLiveState(): DashboardData {
  const now = new Date()
  return {
    mode: 'LIVE',
    currentStudents: 0,
    entriesToday: 0,
    exitsToday: 0,
    hardwareStatus: 'DISCONNECTED',
    ir1Status: 'AWAITING DATA',
    ir2Status: 'AWAITING DATA',
    wifiStatus: 'UNAVAILABLE',
    mysqlStatus: 'DISCONNECTED',
    predictionStatus: 'UNAVAILABLE',
    lastCommunication: 'Awaiting input',
    lastUpdate: formatTimestamp(now),
    records: [],
    hourly: [],
    daily: [{ date: formatDayLabel(now), students: 0 }],
  }
}

function loadSavedLiveState(): DashboardData | null {
  try {
    const raw = window.localStorage.getItem(getStorageKey())
    if (!raw) return null
    const parsed = JSON.parse(raw) as DashboardData
    if (!parsed || parsed.mode !== 'LIVE') return null
    return {
      ...parsed,
      hardwareStatus: 'DISCONNECTED',
      ir1Status: 'AWAITING DATA',
      ir2Status: 'AWAITING DATA',
    }
  } catch {
    return null
  }
}

interface OccupancyUpdateParams {
  studentCount: number
  event: 'ENTRY' | 'EXIT' | 'HEARTBEAT' | 'SYNC'
  source: string
  receivedAt: string
  recordId: number
  entriesDelta: number
  exitsDelta: number
  sensor1?: boolean
  sensor2?: boolean
  isHardware: boolean
}

function applyOccupancyUpdate(prev: DashboardData, params: OccupancyUpdateParams): DashboardData {
  const base = prev.mode === 'DEMO' ? createEmptyLiveState() : prev
  const eventDate = new Date(params.receivedAt)
  const timestamp = formatTimestamp(eventDate)
  const timeLabel = formatTimeLabel(eventDate)
  const dayLabel = formatDayLabel(eventDate)
  const clampedCount = Math.max(0, Math.min(CAPACITY, params.studentCount))

  let nextRecords = base.records
  if (params.event !== 'HEARTBEAT') {
    const record: OccupancyRecord = {
      id: params.recordId,
      studentCount: clampedCount,
      event: params.event,
      timestamp,
      source: params.source,
    }
    nextRecords = [record, ...base.records].slice(0, 100)
  }

  const hourly = [...base.hourly]
  const existingHourIdx = hourly.findIndex((point) => point.time === timeLabel)
  if (existingHourIdx >= 0) {
    hourly[existingHourIdx] = { time: timeLabel, students: clampedCount }
  } else {
    hourly.push({ time: timeLabel, students: clampedCount })
  }

  const daily = [...base.daily]
  const existingDayIdx = daily.findIndex((point) => point.date === dayLabel)
  if (existingDayIdx >= 0) {
    daily[existingDayIdx] = { date: dayLabel, students: clampedCount }
  } else {
    daily.push({ date: dayLabel, students: clampedCount })
  }

  return {
    ...base,
    mode: 'LIVE',
    currentStudents: clampedCount,
    entriesToday: Math.max(0, base.entriesToday + params.entriesDelta),
    exitsToday: Math.max(0, base.exitsToday + params.exitsDelta),
    hardwareStatus: params.isHardware ? 'CONNECTED' : base.hardwareStatus,
    ir1Status: params.isHardware ? (params.sensor1 ? 'TRIGGERED' : 'AVAILABLE') : base.ir1Status,
    ir2Status: params.isHardware ? (params.sensor2 ? 'TRIGGERED' : 'AVAILABLE') : base.ir2Status,
    lastCommunication: params.isHardware ? timestamp : base.lastCommunication,
    lastUpdate: timestamp,
    predictionStatus: nextRecords.length >= 2 ? 'AVAILABLE' : 'UNAVAILABLE',
    records: nextRecords,
    hourly: hourly.slice(-24),
    daily: daily.slice(-7),
  }
}

function computeAnalytics(data: DashboardData, current: number) {
  const recent = data.records.slice(0, 20).reverse()
  let predicted: number | null = null
  let trend: 'Increasing' | 'Decreasing' | 'Stable' | 'Unavailable' = 'Unavailable'
  let trendDetail = data.mode === 'DEMO' ? 'Demo data' : 'Needs 2+ recorded events'

  if (recent.length >= 2) {
    const n = recent.length
    let sumX = 0
    let sumY = 0
    let sumXY = 0
    let sumXX = 0
    for (let i = 0; i < n; i++) {
      const y = recent[i].studentCount
      sumX += i
      sumY += y
      sumXY += i * y
      sumXX += i * i
    }
    const denominator = n * sumXX - sumX * sumX
    const slope = denominator === 0 ? 0 : (n * sumXY - sumX * sumY) / denominator
    predicted = Math.max(0, Math.min(CAPACITY, Math.round(current + slope * 3)))
    if (slope > 0.15) trend = 'Increasing'
    else if (slope < -0.15) trend = 'Decreasing'
    else trend = 'Stable'
    trendDetail = data.mode === 'DEMO'
      ? 'Based on demo trend data'
      : `Linear trend (${slope >= 0 ? '+' : ''}${slope.toFixed(2)}/event)`
  }

  let peakTime = 'Unavailable'
  let peakDetail = 'No recorded events yet'
  if (data.hourly.length > 0) {
    let best = data.hourly[0]
    for (const point of data.hourly) {
      if (point.students >= best.students) best = point
    }
    peakTime = best.time
    peakDetail = `Peak ${best.students} students`
  }

  return { predicted, trend, trendDetail, peakTime, peakDetail }
}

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

function Panel({ title, subtitle, icon, children, className = '', headerAction }: {
  title: string; subtitle?: string; icon: ReactNode; children: ReactNode; className?: string; headerAction?: ReactNode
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
        {headerAction && <div className="panel-action">{headerAction}</div>}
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
  const [liveData, setLiveData] = useState<DashboardData | null>(() => loadSavedLiveState())
  const [serialWarning, setSerialWarning] = useState('')
  const [commandInput, setCommandInput] = useState('')
  const [manualCountDraft, setManualCountDraft] = useState<string | null>(null)
  const [showSerialLog, setShowSerialLog] = useState(true)
  const lastEventFingerprintRef = useRef<Map<string, string>>(new Map())
  const manualIdCounterRef = useRef(1001)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!liveData || liveData.mode !== 'LIVE') return
    try {
      window.localStorage.setItem(getStorageKey(), JSON.stringify(liveData))
    } catch {
      // Ignore storage quota errors in restricted browsing modes.
    }
  }, [liveData])

  const handleHardwareMessage = useCallback((message: Esp32HardwareMessage) => {
    const fingerprint = `${message.eventType}:${message.studentCount ?? 'auto'}:${message.sensor1}:${message.sensor2}`
    if (message.eventType !== 'HEARTBEAT' && message.hasExplicitEventId) {
      if (lastEventFingerprintRef.current.get(message.eventId) === fingerprint) return
      lastEventFingerprintRef.current.set(message.eventId, fingerprint)
      if (lastEventFingerprintRef.current.size > 500) {
        const firstKey = lastEventFingerprintRef.current.keys().next().value
        if (firstKey) lastEventFingerprintRef.current.delete(firstKey)
      }
    }

    setSerialWarning('')
    setLiveData((current) => {
      const base = current && current.mode === 'LIVE' ? current : createEmptyLiveState()
      const inferredCount = message.studentCount !== undefined
        ? message.studentCount
        : message.eventType === 'ENTRY'
          ? Math.min(CAPACITY, base.currentStudents + 1)
          : message.eventType === 'EXIT'
            ? Math.max(0, base.currentStudents - 1)
            : base.currentStudents

      const numericId = Number(message.eventId.replace(/\D/g, '').slice(-8)) || Date.now() % 100000000
      return applyOccupancyUpdate(base, {
        studentCount: inferredCount,
        event: message.eventType,
        source: message.deviceId.includes('ESP32') ? 'ESP32_IR' : message.deviceId,
        receivedAt: message.receivedAt,
        recordId: numericId,
        entriesDelta: message.eventType === 'ENTRY' ? 1 : 0,
        exitsDelta: message.eventType === 'EXIT' ? 1 : 0,
        sensor1: message.sensor1,
        sensor2: message.sensor2,
        isHardware: true,
      })
    })

    if (message.studentCount !== undefined) {
      void dashboardService.submitHardwareEvent(message).catch((submitError) => {
        setSerialWarning(submitError instanceof Error ? submitError.message : 'Could not submit hardware event')
      })
    }
  }, [])

  const serial = useEsp32Serial(handleHardwareMessage)
  const data = liveData ?? fetchedData

  const ensureLiveSession = useCallback(() => {
    setLiveData((current) => {
      if (current && current.mode === 'LIVE') return current
      return createEmptyLiveState()
    })
  }, [])

  const applyManualCount = useCallback((targetCount: number, eventKind?: 'ENTRY' | 'EXIT' | 'SYNC') => {
    const clamped = Math.max(0, Math.min(CAPACITY, Math.round(targetCount)))
    setSerialWarning('')
    setLiveData((current) => {
      const base = current && current.mode === 'LIVE' ? current : createEmptyLiveState()
      const delta = clamped - base.currentStudents
      const inferredEvent: 'ENTRY' | 'EXIT' | 'SYNC' = eventKind
        ?? (delta > 0 ? 'ENTRY' : delta < 0 ? 'EXIT' : 'SYNC')
      const recordId = manualIdCounterRef.current++
      return applyOccupancyUpdate(base, {
        studentCount: clamped,
        event: inferredEvent,
        source: 'MANUAL_INPUT',
        receivedAt: new Date().toISOString(),
        recordId,
        entriesDelta: delta > 0 ? delta : 0,
        exitsDelta: delta < 0 ? Math.abs(delta) : 0,
        isHardware: false,
      })
    })
  }, [])

  const handleResetSession = useCallback(() => {
    lastEventFingerprintRef.current.clear()
    setSerialWarning('')
    setManualCountDraft(null)
    const fresh = createEmptyLiveState()
    if (serial.connected) {
      fresh.hardwareStatus = 'CONNECTED'
      fresh.ir1Status = 'AVAILABLE'
      fresh.ir2Status = 'AVAILABLE'
      fresh.lastCommunication = 'Session reset'
    }
    setLiveData(fresh)
    try {
      window.localStorage.setItem(getStorageKey(), JSON.stringify(fresh))
    } catch {
      // Ignore storage errors.
    }
  }, [serial.connected])

  const handleReturnToDemo = useCallback(() => {
    lastEventFingerprintRef.current.clear()
    setSerialWarning('')
    setManualCountDraft(null)
    setLiveData(null)
    try {
      window.localStorage.removeItem(getStorageKey())
    } catch {
      // Ignore storage errors.
    }
  }, [])

  if (loading) return <main className="dashboard loading-screen"><div className="spinner" /><span>Loading ClassPulse data...</span></main>
  if (!data) return <main className="dashboard loading-screen"><p>{error || 'No dashboard data available.'}</p></main>

  const handleSerialConnect = async () => {
    ensureLiveSession()
    await serial.connect()
  }

  const handleSerialToggle = async () => {
    if (serial.connected) {
      await serial.disconnect()
      setLiveData((current) => current ? {
        ...current,
        hardwareStatus: 'DISCONNECTED',
        ir1Status: 'UNAVAILABLE',
        ir2Status: 'UNAVAILABLE',
        lastCommunication: 'Disconnected',
      } : current)
      return
    }
    await handleSerialConnect()
  }

  const handleAutoDetect = async () => {
    ensureLiveSession()
    await serial.autoDetect()
  }

  const handleSendSerialCommand = async (cmd: string) => {
    if (!cmd.trim()) return
    ensureLiveSession()
    await serial.sendCommand(cmd)
  }

  const handleCommandFormSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!commandInput.trim()) return
    const ok = await serial.sendCommand(commandInput)
    if (ok) setCommandInput('')
  }

  const handleManualCountSubmit = (e: FormEvent) => {
    e.preventDefault()
    const raw = manualCountDraft ?? String(current)
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return
    applyManualCount(parsed)
    setManualCountDraft(null)
  }

  const current = Math.max(0, Math.min(CAPACITY, data.currentStudents))
  const available = CAPACITY - current
  const occupancy = (current / CAPACITY) * 100
  const occupancyStatus = occupancy >= 100 ? 'Full' : occupancy >= 85 ? 'Near Capacity' : occupancy >= 60 ? 'Moderate' : 'Normal'
  const latest = data.records[0]
  const analytics = computeAnalytics(data, current)
  const effectiveHardwareStatus = serial.connected ? 'CONNECTED' : data.hardwareStatus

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
          <StatusBadge status={effectiveHardwareStatus} />
          {data.mode === 'DEMO'
            ? <span className="demo-tag">DEMO MODE</span>
            : <span className="live-tag">LIVE SESSION</span>}
        </div>
        <div className="time-block">
          <div className="current-time">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
          <div className="current-date">{now.toLocaleDateString([], { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</div>
          <div className="last-update">Last update: {data.lastUpdate}</div>
        </div>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <section className="metrics-grid" aria-label="Occupancy metrics">
        <MetricCard
          label="Current Students"
          value={current}
          detail={
            serial.connected
              ? `ESP32 connected · ${serial.rxCount} serial packet${serial.rxCount === 1 ? '' : 's'} received`
              : data.mode === 'DEMO'
                ? 'Demo sample count'
                : 'Live session count'
          }
          accent="#3B82F6"
        />
        <MetricCard label="Available Seats" value={available} detail="Out of 60 seats" accent="#20B8AA" />
        <MetricCard label="Occupancy" value={`${occupancy.toFixed(1)}%`} detail="Percentage of capacity" accent="#A78BFA" />
        <MetricCard label="Occupancy Status" value={occupancyStatus} detail="Live capacity state" accent={occupancyStatus === 'Full' ? '#EF4444' : '#22C55E'} />
      </section>

      <div className="monitor-grid">
        <Panel
          title="Hardware Monitoring"
          subtitle="Connect ESP32 via USB Serial anytime & send commands"
          icon={<Cpu size={20} />}
          className="hardware-panel"
        >
          <div className="hardware-content">
            <div className="hardware-row">
              <div><Usb size={16} /><span>ESP32-S3 USB Serial</span></div>
              <StatusBadge status={effectiveHardwareStatus} />
            </div>
            <div className="sensor-grid">
              <div className="sensor-row"><span>IR Sensor 1</span><StatusBadge status={serial.connected && data.ir1Status === 'AWAITING DATA' ? 'AVAILABLE' : data.ir1Status} /></div>
              <div className="sensor-row"><span>IR Sensor 2</span><StatusBadge status={serial.connected && data.ir2Status === 'AWAITING DATA' ? 'AVAILABLE' : data.ir2Status} /></div>
            </div>
            <div className="communication-row"><span>Last communication</span><strong>{data.lastCommunication}</strong></div>
            <div className={`warning-box ${serial.error || serialWarning ? 'is-error' : serial.connected ? 'is-connected' : ''}`}>
              {serial.error || serialWarning
                ? serial.error || serialWarning
                : serial.connected
                  ? (serial.statusMessage || `ESP32 connected${serial.portName ? ` · ${serial.portName}` : ''}.`)
                  : serial.statusMessage
                    ? serial.statusMessage
                    : data.mode === 'DEMO'
                      ? 'Demo mode active. Click Connect to pair your ESP32 or give inputs on the right.'
                      : 'Live session ready. Connect your ESP32 anytime or give manual inputs.'}
            </div>

            <label className="port-label" htmlFor="serial-port">USB Serial Port & Baud Rate</label>
            <div className="port-controls">
              <select id="serial-port" value={serial.portName} disabled>
                <option value="">
                  {serial.portName || (serial.pairedPortsCount > 0 ? 'Paired ESP32 ready (Auto-detect)' : 'Select COM port')}
                </option>
                {serial.portName && <option value={serial.portName}>{serial.portName}</option>}
              </select>
              <select
                aria-label="Baud rate"
                className="baud-select"
                value={serial.baudRate}
                onChange={(e) => serial.setBaudRate(Number(e.target.value))}
                disabled={serial.connected}
              >
                <option value={115200}>115200</option>
                <option value={9600}>9600</option>
                <option value={57600}>57600</option>
              </select>
              <button
                type="button"
                title="Select serial port"
                onClick={() => void handleSerialConnect()}
                disabled={!serial.supported || serial.connected || serial.connecting}
              >
                <RefreshCw size={16} />
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => void handleSerialToggle()}
                disabled={!serial.supported || serial.connecting}
              >
                {serial.connecting ? 'Connecting...' : serial.connected ? 'Disconnect' : 'Connect'}
              </button>
              <button
                type="button"
                onClick={() => void handleAutoDetect()}
                disabled={!serial.supported || serial.connected || serial.connecting}
              >
                Auto-detect
              </button>
            </div>

            <div className="tx-section">
              <div className="tx-header">
                <span>Send Input / Command to ESP32 (Serial TX)</span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setShowSerialLog((v) => !v)}
                >
                  <Terminal size={12} /> {showSerialLog ? 'Hide Log' : 'Show Log'} ({serial.logs.length})
                </button>
              </div>
              <div className="tx-quick-buttons">
                <button type="button" disabled={!serial.connected} onClick={() => void handleSendSerialCommand('ENTRY')}>TX: ENTRY</button>
                <button type="button" disabled={!serial.connected} onClick={() => void handleSendSerialCommand('EXIT')}>TX: EXIT</button>
                <button type="button" disabled={!serial.connected} onClick={() => void handleSendSerialCommand('STATUS')}>TX: STATUS</button>
                <button type="button" disabled={!serial.connected} onClick={() => void handleSendSerialCommand('RESET')}>TX: RESET</button>
              </div>
              <form className="tx-form" onSubmit={(e) => void handleCommandFormSubmit(e)}>
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder={serial.connected ? 'Type command or JSON to send to ESP32...' : 'Connect ESP32 to send serial commands'}
                  disabled={!serial.connected}
                />
                <button type="submit" disabled={!serial.connected || !commandInput.trim()}>
                  <Send size={14} /> Send
                </button>
              </form>
            </div>

            {showSerialLog && (
              <div className="serial-log-box">
                <div className="serial-log-header">
                  <span>Serial Monitor (RX / TX)</span>
                  {serial.logs.length > 0 && (
                    <button type="button" className="text-button" onClick={serial.clearLogs}>Clear</button>
                  )}
                </div>
                <div className="serial-log-list">
                  {serial.logs.length === 0
                    ? <div className="serial-log-empty">No serial traffic yet. Connect ESP32 to inspect live packets.</div>
                    : serial.logs.map((entry) => (
                      <div key={entry.id} className={`serial-log-row dir-${entry.direction.toLowerCase()}`}>
                        <span className="log-time">{entry.time}</span>
                        <span className="log-dir">{entry.direction}</span>
                        <code className="log-text">{entry.text}</code>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {!serial.supported && (
              <p className="browser-note">
                Web Serial requires Chrome or Edge on desktop over HTTPS. Use the manual input controls on the right in any browser.
              </p>
            )}
          </div>
        </Panel>

        <Panel
          title="Live Occupancy & Inputs"
          subtitle="Verified events & direct classroom input controls"
          icon={<Radio size={20} />}
          className="live-panel"
          headerAction={(
            <div className="session-actions">
              {data.mode === 'LIVE' && !serial.connected && (
                <button type="button" className="mini-button" onClick={handleReturnToDemo}>Demo View</button>
              )}
              <button type="button" className="mini-button" onClick={handleResetSession} title="Reset live session counts to 0">
                <RotateCcw size={13} /> Reset
              </button>
            </div>
          )}
        >
          <div className="live-content">
            <div className="event-grid">
              <div className="event-card">
                <span>Entries Today</span>
                <strong>{data.entriesToday}</strong>
                <small>{data.mode === 'DEMO' ? 'Demo total' : 'Live session entries'}</small>
              </div>
              <div className="event-card">
                <span>Exits Today</span>
                <strong>{data.exitsToday}</strong>
                <small>{data.mode === 'DEMO' ? 'Demo total' : 'Live session exits'}</small>
              </div>
              <div className="event-card latest-event">
                <span>Last Detected Event</span>
                {latest ? (
                  <>
                    <strong className={latest.event === 'EXIT' ? 'exit-text' : 'entry-text'}>{latest.event}</strong>
                    <small>{latest.source} · {latest.timestamp}</small>
                  </>
                ) : (
                  <>
                    <strong className="muted-text">NONE YET</strong>
                    <small>Awaiting first input or IR event</small>
                  </>
                )}
              </div>
            </div>

            <div className="latest-activity">
              <span>Latest Activity</span>
              <strong>{latest ? `Record #${latest.id}` : 'Live Session Ready'}</strong>
              <p>
                {latest
                  ? `${latest.event} detected (${latest.source}) · Student count ${latest.studentCount}`
                  : 'Connect your ESP32 or use the input controls below to test and record live classroom occupancy.'}
              </p>
            </div>

            <div className="input-console">
              <div className="input-console-header">
                <span>Give Direct Classroom Input</span>
                <small>Updates all dashboard metrics, charts & predictions</small>
              </div>
              <div className="input-actions-row">
                <button
                  type="button"
                  className="input-btn entry-btn"
                  onClick={() => {
                    setManualCountDraft(null)
                    applyManualCount((data.mode === 'DEMO' ? 0 : current) + 1, 'ENTRY')
                  }}
                  disabled={data.mode === 'LIVE' && current >= CAPACITY}
                >
                  <ArrowUpRight size={15} /> +1 Entry
                </button>
                <button
                  type="button"
                  className="input-btn exit-btn"
                  onClick={() => {
                    setManualCountDraft(null)
                    applyManualCount((data.mode === 'DEMO' ? 0 : current) - 1, 'EXIT')
                  }}
                  disabled={data.mode === 'LIVE' && current <= 0}
                >
                  <ArrowDownLeft size={15} /> -1 Exit
                </button>
                <form className="set-count-form" onSubmit={handleManualCountSubmit}>
                  <label htmlFor="manual-count-input">Count (0–60)</label>
                  <input
                    id="manual-count-input"
                    type="number"
                    min={0}
                    max={CAPACITY}
                    value={manualCountDraft ?? String(current)}
                    onChange={(e) => setManualCountDraft(e.target.value)}
                  />
                  <button type="submit" className="input-btn apply-btn">Apply</button>
                </form>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Predictive Analytics" subtitle="Calculated from recorded occupancy history" icon={<ChartNoAxesCombined size={20} />} className="prediction-panel">
        <div className="prediction-grid">
          <div className="prediction-card">
            <span>Predicted Occupancy</span>
            {analytics.predicted === null
              ? <strong>Unavailable</strong>
              : <strong>{analytics.predicted} <small>students</small></strong>}
            <p>
              {analytics.predicted === null
                ? 'Needs at least 2 recorded events'
                : `${((analytics.predicted / CAPACITY) * 100).toFixed(1)}% · Projected next interval`}
            </p>
          </div>
          <div className="prediction-card">
            <span>Observed Peak Time</span>
            <strong>{analytics.peakTime}</strong>
            <p>{analytics.peakDetail}</p>
          </div>
          <div className="prediction-card">
            <span>Occupancy Trend</span>
            <strong>{analytics.trend}</strong>
            <p>{analytics.trendDetail}</p>
          </div>
          <div className="prediction-card">
            <span>Prediction Service</span>
            <StatusBadge status={analytics.predicted !== null ? 'AVAILABLE' : 'UNAVAILABLE'} />
            <p>{data.mode === 'DEMO' ? 'Demo trend only' : 'Live-data trend calculation'}</p>
          </div>
        </div>
        <p className="prediction-note">Simple linear trend projection using the latest recorded occupancy events (clamped 0–60).</p>
      </Panel>

      <div className="charts-grid">
        <Panel title="Hourly Occupancy" subtitle={data.mode === 'DEMO' ? 'Demo data - not live occupancy' : 'Live session occupancy timeline'} icon={<CircleGauge size={20} />} className="chart-panel">
          <div className="chart-box">
            {data.hourly.length === 0 ? (
              <div className="empty-chart">No live data points yet. Send an ESP32 event or give an input above.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.hourly} margin={{ top: 12, right: 12, bottom: 0, left: -18 }}>
                  <CartesianGrid stroke="#20344B" strokeDasharray="5 5" />
                  <XAxis dataKey="time" stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} />
                  <YAxis stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} domain={[0, 60]} />
                  <Tooltip content={<ChartTooltip />} />
                  <Line type="monotone" dataKey="students" stroke="#F59E0B" strokeWidth={3} dot={{ r: 4, fill: '#F59E0B' }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>
        <Panel title="Daily Occupancy Trend" subtitle={data.mode === 'DEMO' ? 'Demo seven-day history' : 'Live daily occupancy'} icon={<CalendarDays size={20} />} className="chart-panel">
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

      <Panel title="Entry vs Exit" subtitle={data.mode === 'DEMO' ? 'Demo totals - not live events' : 'Live session event totals'} icon={<Activity size={20} />} className="entry-chart-panel">
        <div className="chart-box compact-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={[{ name: 'Entries', value: data.entriesToday }, { name: 'Exits', value: data.exitsToday }]} margin={{ top: 12, right: 12, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="#20344B" strokeDasharray="5 5" />
              <XAxis dataKey="name" stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} />
              <YAxis stroke="#91A4BA" tick={{ fill: '#91A4BA', fontSize: 11 }} allowDecimals={false} />
              <Tooltip cursor={{ fill: 'rgba(245,158,11,.08)' }} />
              <Bar dataKey="value" fill="#F59E0B" radius={[5, 5, 0, 0]} maxBarSize={64} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel title="Recent Activity" subtitle="Latest occupancy records" icon={<Activity size={20} />} className="activity-panel">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Record ID</th><th>Student Count</th><th>Event</th><th>Timestamp</th><th>Data Source</th></tr></thead>
            <tbody>
              {data.records.length === 0 ? (
                <tr>
                  <td colSpan={5} className="empty-table-cell">No events recorded in this live session yet.</td>
                </tr>
              ) : data.records.map((record) => (
                <tr key={record.id}>
                  <td>#{record.id}</td>
                  <td>{record.studentCount}</td>
                  <td><span className={`event-badge ${record.event.toLowerCase()}`}>{record.event}</span></td>
                  <td>{record.timestamp}</td>
                  <td>{record.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </main>
  )
}
