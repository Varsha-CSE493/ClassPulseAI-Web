import { useCallback, useEffect, useRef, useState } from 'react'
import type { Esp32HardwareMessage, SerialLogEntry } from '../types/dashboard'
import {
  formatSerialLabel,
  getSerialApi,
  isWebSerialSupported,
  parseEsp32Line,
  type SerialPortLike,
} from '../services/serial'

function makeLog(direction: SerialLogEntry['direction'], text: string): SerialLogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    direction,
    text,
  }
}

export function useEsp32Serial(
  onMessage: (message: Esp32HardwareMessage) => void,
) {
  const supported = isWebSerialSupported()
  const onMessageRef = useRef(onMessage)
  useEffect(() => {
    onMessageRef.current = onMessage
  }, [onMessage])
  const portRef = useRef<SerialPortLike | null>(null)
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null)
  const closingRef = useRef(false)
  const [connected, setConnected] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [baudRate, setBaudRate] = useState(115200)
  const [portName, setPortName] = useState('')
  const [pairedPorts, setPairedPorts] = useState<SerialPortLike[]>([])
  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState('')
  const [logs, setLogs] = useState<SerialLogEntry[]>([])
  const [rxCount, setRxCount] = useState(0)

  const appendLog = useCallback((direction: SerialLogEntry['direction'], text: string) => {
    setLogs((prev) => [makeLog(direction, text), ...prev].slice(0, 40))
  }, [])

  const refreshPairedPorts = useCallback(async () => {
    const serial = getSerialApi()
    if (!serial) return []
    try {
      const ports = await serial.getPorts()
      setPairedPorts(ports)
      return ports
    } catch {
      return []
    }
  }, [])

  const cleanupConnection = useCallback((reason?: string) => {
    readerRef.current = null
    portRef.current = null
    setConnected(false)
    setPortName('')
    if (reason) {
      setStatusMessage(reason)
      appendLog('SYS', reason)
    }
  }, [appendLog])

  const readLoop = useCallback(async (port: SerialPortLike) => {
    if (!port.readable) {
      setError('Serial port opened without a readable stream.')
      cleanupConnection()
      return
    }
    const reader = port.readable.getReader()
    readerRef.current = reader
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      const processLine = (rawLine: string) => {
        const line = rawLine.trim()
        if (!line) return
        setRxCount((c) => c + 1)
        appendLog('RX', line)
        try {
          const message = parseEsp32Line(line)
          if (message) {
            onMessageRef.current(message)
            setError('')
            setStatusMessage(`Receiving live data from ${message.deviceId}`)
          }
        } catch (parseError) {
          setError(parseError instanceof Error ? parseError.message : 'Rejected ESP32 serial data')
        }
      }

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let match = /\r\n|\n|\r/.exec(buffer)
        while (match) {
          const line = buffer.slice(0, match.index)
          buffer = buffer.slice(match.index + match[0].length)
          processLine(line)
          match = /\r\n|\n|\r/.exec(buffer)
        }
        // Flush complete JSON objects even if the ESP32 sketch uses Serial.print() without a newline.
        const openBrace = buffer.indexOf('{')
        const closeBrace = buffer.lastIndexOf('}')
        if (openBrace >= 0 && closeBrace > openBrace) {
          const candidate = buffer.slice(openBrace, closeBrace + 1)
          try {
            JSON.parse(candidate)
            buffer = buffer.slice(closeBrace + 1)
            processLine(candidate)
          } catch {
            // Incomplete JSON chunk; wait for the rest of the packet.
          }
        }
      }
      if (buffer.trim()) processLine(buffer)
    } catch (readError) {
      if (!closingRef.current) {
        const msg = readError instanceof Error ? readError.message : 'ESP32 serial connection lost'
        setError(msg)
        appendLog('SYS', msg)
      }
    } finally {
      try {
        reader.releaseLock()
      } catch {
        // Ignore lock release failure if stream already errored.
      }
      if (!closingRef.current && portRef.current === port) {
        cleanupConnection('ESP32 disconnected. Click Connect to reconnect anytime.')
      }
    }
  }, [appendLog, cleanupConnection])

  const openPort = useCallback(async (port: SerialPortLike) => {
    closingRef.current = false
    setConnecting(true)
    setError('')
    try {
      await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' })
      // Assert both DTR and RTS so ESP32-S3 USB-CDC streams while keeping EN=1 and IO0=1 on auto-reset circuits.
      await port.setSignals?.({ dataTerminalReady: true, requestToSend: true }).catch(() => undefined)
      if (!port.readable) {
        await port.close().catch(() => undefined)
        throw new Error('The selected port has no readable stream. Check the ESP32 USB serial port.')
      }
      const label = formatSerialLabel(port)
      portRef.current = port
      setConnected(true)
      setRxCount(0)
      setPortName(label)
      setStatusMessage('Connected — listening for ESP32 data. You can also send commands below.')
      appendLog('SYS', `Connected to ${label} @ ${baudRate} baud`)
      void refreshPairedPorts()
      void readLoop(port)
    } catch (connectError) {
      setConnected(false)
      const msg = connectError instanceof Error ? connectError.message : 'Could not open the ESP32 serial port'
      if (!msg.toLowerCase().includes('no port selected')) {
        setError(msg)
        appendLog('SYS', `Connection error: ${msg}`)
      }
    } finally {
      setConnecting(false)
    }
  }, [appendLog, baudRate, readLoop, refreshPairedPorts])

  const connect = useCallback(async () => {
    if (!supported) {
      setError('Web Serial is not supported in this browser. Open this site in Chrome or Edge on desktop.')
      return
    }
    const serial = getSerialApi()
    if (!serial) return
    try {
      setError('')
      const port = await serial.requestPort()
      await openPort(port)
    } catch (selectError) {
      const msg = selectError instanceof Error ? selectError.message : 'Could not select ESP32 serial port'
      if (!msg.toLowerCase().includes('no port selected')) {
        setError(msg)
      }
    }
  }, [openPort, supported])

  const autoDetect = useCallback(async () => {
    if (!supported) {
      setError('Web Serial is not supported in this browser. Open this site in Chrome or Edge on desktop.')
      return
    }
    const ports = await refreshPairedPorts()
    if (ports.length > 0) {
      await openPort(ports[0])
      return
    }
    await connect()
  }, [connect, openPort, refreshPairedPorts, supported])

  const disconnect = useCallback(async () => {
    closingRef.current = true
    try {
      await readerRef.current?.cancel()
    } catch {
      // The port close operation below is still attempted.
    }
    readerRef.current = null
    const port = portRef.current
    cleanupConnection('Disconnected from ESP32.')
    if (port) await port.close().catch(() => undefined)
    closingRef.current = false
  }, [cleanupConnection])

  const sendCommand = useCallback(async (command: string): Promise<boolean> => {
    const trimmed = command.trim()
    if (!trimmed) return false
    const port = portRef.current
    if (!port || !connected) {
      setError('Connect to the ESP32 serial port before sending serial commands.')
      return false
    }
    if (!port.writable) {
      setError('Connected serial port does not support writing.')
      return false
    }
    const writer = port.writable.getWriter()
    try {
      const encoder = new TextEncoder()
      await writer.write(encoder.encode(`${trimmed}\n`))
      appendLog('TX', trimmed)
      setError('')
      return true
    } catch (writeError) {
      const msg = writeError instanceof Error ? writeError.message : 'Failed to send input to ESP32'
      setError(msg)
      appendLog('SYS', `TX error: ${msg}`)
      return false
    } finally {
      writer.releaseLock()
    }
  }, [appendLog, connected])

  const clearLogs = useCallback(() => setLogs([]), [])

  useEffect(() => {
    if (!supported) return
    const serial = getSerialApi()
    if (!serial) return
    let active = true
    void serial.getPorts().then((ports) => {
      if (active) setPairedPorts(ports)
    }).catch(() => undefined)
    if (!serial.addEventListener) {
      return () => { active = false }
    }

    const handleHardwareDisconnect = (event: Event & { target?: unknown }) => {
      void serial.getPorts().then((ports) => {
        if (active) setPairedPorts(ports)
      }).catch(() => undefined)
      const disconnectedPort = event.target as unknown as SerialPortLike | undefined
      if (portRef.current && disconnectedPort === portRef.current) {
        closingRef.current = true
        cleanupConnection('ESP32 USB cable unplugged. Reconnect anytime.')
        closingRef.current = false
      }
    }
    serial.addEventListener('disconnect', handleHardwareDisconnect)
    return () => {
      active = false
      serial.removeEventListener?.('disconnect', handleHardwareDisconnect)
    }
  }, [cleanupConnection, supported])

  return {
    supported,
    connected,
    connecting,
    baudRate,
    setBaudRate,
    portName,
    pairedPortsCount: pairedPorts.length,
    statusMessage,
    error,
    logs,
    rxCount,
    connect,
    autoDetect,
    disconnect,
    sendCommand,
    clearLogs,
  }
}
