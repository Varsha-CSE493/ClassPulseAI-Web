import { useEffect, useState } from 'react'
import { dashboardService } from '../services/api'
import type { DashboardData } from '../types/dashboard'

export function useDashboard(refreshInterval = 30000) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        if (active) setLoading(true)
        const result = await dashboardService.getDashboard()
        if (active) {
          setData(result)
          setError('')
        }
      } catch (requestError) {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Unable to load dashboard')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    const timer = window.setInterval(load, refreshInterval)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [refreshInterval])

  return { data, loading, error }
}
