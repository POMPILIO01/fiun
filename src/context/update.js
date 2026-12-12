import { createContext, useContext } from 'react'

export const UpdateContext = createContext(null)

export function useUpdate() {
  const context = useContext(UpdateContext)

  if (!context) {
    throw new Error('useUpdate debe usarse dentro de UpdateProvider')
  }

  return context
}
