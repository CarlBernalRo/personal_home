import { useEffect } from 'react'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import {
  collection, query, where, getDocs, doc, getDoc, getDocFromCache, getDocsFromCache, serverTimestamp,
} from 'firebase/firestore'
import { setDoc } from '@/lib/writes'
import { auth, db } from '@/lib/firebase'
import { getUserProfile, mapDoc } from '@/lib/firestore'
import { useAuthStore } from '@/store/auth'

export function useAuthListener() {
  const { setUser, setProfile, setLoading, setAuthError } = useAuthStore()

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      // User signed out — resolve loading immediately
      if (!firebaseUser) {
        setUser(null)
        setProfile(null)
        setLoading(false)
        return
      }

      const userRef = doc(db, 'users', firebaseUser.uid)
      const allowedQuery = query(collection(db, 'allowedUsers'), where('email', '==', firebaseUser.email?.toLowerCase()))
      const granted = (d: Record<string, any> | null) => !!d && d.active === true && d.deleted !== true

      // Opening the app again: what the device already holds (the profile and the access it had) shows the app at
      // once, with no wait on the network; the server's word follows below and still closes the session if access
      // was taken away.
      let shown = false
      try {
        const [cachedUser, cachedAllowed] = await Promise.all([getDocFromCache(userRef), getDocsFromCache(allowedQuery)])
        if (cachedUser.exists() && !cachedAllowed.empty && granted(cachedAllowed.docs[0].data())) {
          setUser(firebaseUser)
          setProfile(mapDoc(cachedUser) as any)
          setLoading(false)
          shown = true
        }
      } catch { /* nothing on the device yet (first sign-in on it): wait for the server */ }

      try {
        // both at once: they don't depend on each other
        const [userSnap, snap] = await Promise.all([getDoc(userRef), getDocs(allowedQuery)])
        const existingProfile = userSnap.exists() ? userSnap.data() : null

        const allowedData = (!snap.empty ? snap.docs[0].data() : null) as Record<string, any> | null
        const hasAccess = granted(allowedData)

        if (!hasAccess || !allowedData) {
          setAuthError(
            allowedData
              ? 'Tu acceso está desactivado. Contacta al administrador.'
              : 'Este usuario no tiene acceso autorizado a la aplicación. Contacta al administrador.',
          )
          setUser(null)
          await signOut(auth)
          return
        }

        // Create or sync profile
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid:         firebaseUser.uid,
            email:       firebaseUser.email?.toLowerCase(),
            displayName: allowedData.name ?? firebaseUser.displayName ?? 'Usuario',
            photoURL:    firebaseUser.photoURL,
            role:        allowedData.role ?? 'integrante',
            householdId: null,
            createdAt:   serverTimestamp(),
          })
        } else if (allowedData.role && allowedData.role !== existingProfile?.role) {
          // Sync role changes
          await setDoc(userRef, { role: allowedData.role }, { merge: true })
        }

        setUser(firebaseUser)
        // the document just read is the profile: read it again only when it was just created or its role changed
        const changed = !userSnap.exists() || (allowedData!.role && allowedData!.role !== existingProfile?.role)
        setProfile(changed ? await getUserProfile(firebaseUser.uid) : (mapDoc(userSnap) as any))
        setLoading(false)
      } catch (err: unknown) {
        // offline with the app already shown from the device: keep it (the next open checks again)
        if (shown) return
        setUser(null)
        setProfile(null)
        setLoading(false)
      }
    })
    return unsub
  }, [setUser, setProfile, setLoading, setAuthError])
}

export function useAuth() {
  const store = useAuthStore()
  const isAdmin = store.profile?.role === 'admin'
  return { ...store, isAdmin: Boolean(isAdmin) }
}
