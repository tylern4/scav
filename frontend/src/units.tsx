import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import type { DistanceUnits } from './utils'

const UNITS_KEY = 'scav_units'

interface UnitsCtx {
  units: DistanceUnits
  setUnits: (u: DistanceUnits) => void
}

const Ctx = createContext<UnitsCtx | null>(null)

function initialUnits(): DistanceUnits {
  try {
    const stored = localStorage.getItem(UNITS_KEY)
    // 'imperial' was the pre-rename stored value for feet.
    return stored === 'feet' || stored === 'imperial' ? 'feet' : 'meters'
  } catch {
    return 'meters'
  }
}

export function UnitsProvider({ children }: { children: ReactNode }) {
  const [units, setUnitsState] = useState<DistanceUnits>(initialUnits)
  const setUnits = useCallback((u: DistanceUnits) => {
    setUnitsState(u)
    try {
      localStorage.setItem(UNITS_KEY, u)
    } catch {
      /* ignore */
    }
  }, [])
  return <Ctx.Provider value={{ units, setUnits }}>{children}</Ctx.Provider>
}

export function useUnits(): UnitsCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useUnits must be used within UnitsProvider')
  return ctx
}
