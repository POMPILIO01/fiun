import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/auth'
import { fetchFollowGraph, requestFollow, unfollowUser } from '../services/follows'

/**
 * Conexiones aceptadas del usuario. Antes se leían de `contacts` (agregar sin
 * permiso); ahora solo aparecen las personas que aceptaron la solicitud.
 */
export function useSavedContacts(enabled = true) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const [contacts, setContacts] = useState([])
  const [loading, setLoading] = useState(() => Boolean(enabled && userId))
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!enabled || !userId) return

    try {
      const graph = await fetchFollowGraph(userId)
      setContacts(
        graph.accepted.map((profile) => ({
          id: profile.id,
          profile,
        })),
      )
      setError('')
    } catch (loadError) {
      setError(
        loadError?.message || 'No se pudieron cargar tus contactos.',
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

    fetchFollowGraph(userId)
      .then((graph) => {
        if (cancelled) return
        setContacts(
          graph.accepted.map((profile) => ({
            id: profile.id,
            profile,
          })),
        )
        setError('')
      })
      .catch((loadError) => {
        if (cancelled) return
        setError(loadError?.message || 'No se pudieron cargar tus contactos.')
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

      const state = await requestFollow(profileId)
      await reload()

      return { duplicate: state === 'accepted', state }
    },
    [reload, userId],
  )

  const remove = useCallback(
    async (profileId) => {
      if (!userId) throw new Error('Necesitas iniciar sesión.')

      await unfollowUser(profileId)
      await reload()
    },
    [reload, userId],
  )

  const isContact = useCallback(
    (profileId) => contacts.some((item) => item.profile?.id === profileId),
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
