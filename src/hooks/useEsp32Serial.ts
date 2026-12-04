import { useCallback, useRef, useState } from 'react'
import type { Esp32HardwareMessage } from '../types/dashboard'
import { getSerialApi, isWebSerialSupported, parseEsp32Line } from '../services/serial'

interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null
  open: (options: { baudRate: number; dataBits: number; stopBits: number; parity: 'none' }) => Promise<void>
  close: () => Promise<void>
}

export function useEsp32Serial(
  onMessage: (message: Esp32HardwareMessage) => void,
) {
  const supported = isWebSerialSupported()
  const portRef = useRef<SerialPortLike | null>(null)
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null)
  const noDataTimerRef = useRef<number | null>(null)
  const [connected, setConnected] = useState(false)
  const [portName, setPortName] = useState('')
  const [error, setError] = useState('')

  const readLoop = useCallback(async (port: SerialPortLike) => {
    if (!port.readable) {
      setError('Serial port opened without a readable stream.')
      return
    }
    const reader = port.readable.getReader()
    readerRef.current = reader
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let newline = buffer.indexOf('\n')
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          if (line) {
            try {
              const message = await parseEsp32Line(line)
              if (message) {
                onMessage(message)
                if (noDataTimerRef.current !== null) {
                  window.clearTimeout(noDataTimerRef.current)
                  noDataTimerRef.current = null
                }
                setError('')
              }
            } catch (parseError) {
              setError(parseError instanceof Error ? parseError.message : 'Rejected ESP32 serial data')
            }
          }
          newline = buffer.indexOf('\n')
        }
      }
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : 'ESP32 serial connection failed')
    } finally {
      reader.releaseLock()
      readerRef.current = null
    }
  }, [onMessage])

  const connect = useCallback(async () => {
    if (!supported) {
      setError('Web Serial is not supported in this browser.')
      return
    }
    const serial = getSerialApi()
    if (!serial) return
    try {
      setError('')
      const port = await serial.requestPort()
      await port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none' })
      if (!port.readable) {
        await port.close()
        throw new Error('The selected port has no readable stream. Check the ESP32 USB serial port.')
      }
      portRef.current = port
      setConnected(true)
      setPortName('USB Serial Device')
      noDataTimerRef.current = window.setTimeout(() => {
        setError('Port is open, but no ESP32 JSON arrived. Check the selected port and close Serial Monitor.')
      }, 5000)
      void readLoop(port)
    } catch (connectError) {
      if (noDataTimerRef.current !== null) {
        window.clearTimeout(noDataTimerRef.current)
        noDataTimerRef.current = null
      }
      setConnected(false)
      setError(connectError instanceof Error ? connectError.message : 'Could not open the ESP32 serial port')
    }
  }, [readLoop, supported])

  const disconnect = useCallback(async () => {
    if (noDataTimerRef.current !== null) {
      window.clearTimeout(noDataTimerRef.current)
      noDataTimerRef.current = null
    }
    try {
      await readerRef.current?.cancel()
    } catch {
      // The port close operation below is still attempted.
    }
    readerRef.current = null
    const port = portRef.current
    portRef.current = null
    setConnected(false)
    setPortName('')
    if (port) await port.close().catch(() => undefined)
  }, [])

  return { supported, connected, portName, error, connect, disconnect }
}
