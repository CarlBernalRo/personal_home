/**
 * The screen shown while the session is being checked (what appears when the page is refreshed). It is the very same
 * drawing as the one in index.html, which shows before any JavaScript has loaded, so nothing jumps between the two. The
 * styles live in index.html.
 */
export function AppLoader() {
  return (
    <div className="boot" role="status" aria-live="polite" aria-label="Cargando Gastos Hogar">
      <span className="boot-glow boot-glow-a"></span><span className="boot-glow boot-glow-b"></span>
      <div className="boot-core">
        <div className="boot-logo">
          <svg className="boot-ring boot-ring-a" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="55" /></svg>
          <svg className="boot-ring boot-ring-b" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="47" /></svg>
          <svg className="boot-mark" viewBox="0 0 64 64" aria-hidden="true">
            <path d="M12 0H64V52L52 64H0V12Z" fill="#52b69a" />
            <path d="M32 11 55 30H48V53H16V30H9Z" fill="#1f252c" />
            <rect className="boot-bar b1" x="22" y="40" width="6" height="8" rx="1.5" fill="#d9ed92" />
            <rect className="boot-bar b2" x="29" y="34" width="6" height="14" rx="1.5" fill="#d9ed92" />
            <rect className="boot-bar b3" x="36" y="28" width="6" height="20" rx="1.5" fill="#d9ed92" />
          </svg>
        </div>
        <p className="boot-name">Gastos Hogar</p>
        <p className="boot-msgs" aria-hidden="true"><span>Abriendo tu sesión…</span><span>Trayendo tus cuentas…</span><span>Poniendo todo en orden…</span></p>
        <span className="boot-track" aria-hidden="true"><span className="boot-fill"></span></span>
      </div>
    </div>
  )
}
