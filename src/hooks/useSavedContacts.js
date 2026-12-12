import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/auth'
import {
  addContact,
  fetchContacts,
  removeContact,
} from '../services/social'

export function useSavedContacts(enabled = true) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const [contacts, setContacts] = useState([])
  const [loading, setLoading] = useState(() => Boolean(enabled && userId))
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!enabled || !userId) return

    try {
      const rows = await fetchContacts(userId)
      setContacts(rows)
      setError('')
    } catch (loadError) {
      setError(
        loadError?.message || 'No se pudieron cargar tus contactos guardados.',
      )
    } finally {
      setLoading(false)
    }
  }, [enabled, userId])

  const reload = useCallback(() => {
    setLoading(true)
    setError('')
    return load()
  }, [load])

  useEffect(() => {
    if (!enabled || !userId) return undefined

    let cancelled = false

    fetchContacts(userId)
      .then((rows) => {
        if (cancelled) return
        setContacts(rows)
        setError('')
      })
      .catch((loadError) => {
        if (cancelled) return
        setError(
          loadError?.message ||
            'No se pudieron cargar tus contactos guardados.',
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [enabled, userId])

  const add = useCallback(
    async (profileId) => {
      if (!userId) throw new Error('Necesitas iniciar sesión.')

      const result = await addContact(userId, profileId)
      if (!result.duplicate) await reload()

      return result
    },
    [reload, userId],
  )

  const remove = useCallback(
    async (profileId) => {
      if (!userId) throw new Error('Necesitas iniciar sesión.')

      await removeContact(userId, profileId)
      await reload()
    },
    [reload, userId],
  )

  const isContact = useCallback(
    (profileId) =>
      contacts.some((item) => item.profile?.id === profileId),
    [contacts],
  )

  return {
    add,
    contacts,
    error,
    isContact,
    loading,
    reload,
    remove,
  }
}
