# Gastos Hogar · Sistema de diseño "Fiesta"

La referencia visual aprobada es [preview.html](preview.html), con escritorio y celular en los dos temas.
Este documento recoge las reglas para aplicarla en la app.

## Principios

1. **Cada vista responde una sola pregunta.** Lo que no le toca a una vista no se repite en ella. Como mucho aparece en una línea con un enlace a la vista que sí lo muestra.
2. **Registrar está siempre a un toque.**
   - En el celular, el "+" en el centro de la barra inferior.
   - En escritorio, el botón "Registrar" de la barra superior, también con la tecla **N**.
   - Los dos abren la misma hoja (`RegisterSheet` en `components/layout/QuickActions.tsx`).
3. **El color dice algo.**
   - El violeta marca lo activo y la acción principal.
   - Magenta y ámbar son para lo que pide atención.
   - El estado nunca se comunica solo con color: va acompañado de una palabra o un ícono.
4. **Un solo momento llamativo por vista.** Por ejemplo, el degradado de "Libre" en Inicio. Todo lo demás va sobre superficies tranquilas.

## Tokens

Los colores se definen en `src/index.css` como `r g b` y se activan con `:root[data-theme="dark" | "light"]`. Tailwind los expone en `tailwind.config.ts`.

| Clase | Uso | Oscuro | Claro |
|---|---|---|---|
| `bg-canvas` | Fondo de página | `#140b24` | `#f7f3ff` |
| `bg-s1` | Tarjetas y paneles | `#1e1236` | `#ffffff` |
| `bg-s2` | Filas dentro de una tarjeta, campos | `#2a1a4a` | `#efe8fd` |
| `bg-s3` | Hover y seleccionado | `#36235c` | `#e4d9fb` |
| `border-line` | Bordes | `#3a2766` | `#e0d4fb` |
| `text-t1` / `t2` / `t3` | Texto principal, secundario y pistas | `#fbf7ff` / `#d9cdef` / `#b8a8d6` | `#1d1033` / `#4b3a6b` / `#5f4d80` |
| `bg-acc` · `text-acc-fg` | Violeta: acción principal / violeta como texto | `#7c3aed` · `#c4a8ff` | `#7c3aed` · `#6d28d9` |
| `bg-hot` · `text-hot-fg` | Magenta | `#d61f69` · `#ff7ab6` | `#d61f69` · `#be185d` |
| `bg-sun`, `bg-coral` | Ámbar y coral (rellenos) | `#ffb020`, `#ff7a59` | igual |
| `text-pos` / `warn` / `danger` / `info` | Estados | claros | oscuros |
| `text-on` | Texto sobre un relleno fuerte | blanco | blanco |
| `text-ink` | Texto sobre un relleno brillante (ámbar) | `#2a1206` | igual |

Todos los pares texto/superficie cumplen AA (4,5:1) o más en los dos temas.

**Degradados:**
- `--grad-hero` (violeta → magenta): para la cifra protagonista y "Registrar".
- `--grad-warm` (ámbar → coral): para pagos que se acercan.

**Paletas de Tailwind (`amber-300`, `sky-500/15`…):**
- Siguen funcionando.
- En el tema claro se reflejan: un tono claro pensado para el oscuro pasa a su tono oscuro equivalente.
- `white` es la tinta de superposición: blanco en el tema oscuro y tinta oscura en el claro. Por eso `border-white/10` y `bg-white/5` se ven en los dos.
- El código nuevo usa los tokens, no colores hex sueltos.

**Gráficas:** se usa `components/ui/palette.ts`. Cada color tiene contraste de 3:1 o más sobre las tarjetas de los dos temas.

## Tipografía

- **Unbounded** (`font-display`): títulos y las cifras que mandan en una vista. Es ancha y pesada: a igual tamaño se ve más grande que Manrope, así que se usa poco.
- **Manrope**: todo lo demás, incluidas las cifras secundarias (`font-sans font-bold tabular-nums`). El texto base mide 14–16 px. Las pistas nunca bajan de 11 px.
- Las etiquetas no van en mayúsculas sostenidas.

### Escala de tamaños

La relevancia se marca con el tamaño, de mayor a menor. Cada nivel tiene un uso; no se inventan tamaños intermedios.

| Nivel | Uso | Clase |
|---|---|---|
| 1 | La cifra principal de la vista, una sola (proyección en Inicio, total en Finanzas) | `font-display text-3xl sm:text-4xl` |
| 2 | Título de página (`h1`) | `font-display text-xl font-bold` |
| 3 | Cifra destacada de un bloque (neto del período, lo que se debe en Compartidas) | `font-display text-xl` o `text-2xl sm:text-3xl` en la franja de Compartidas |
| 4 | Título de panel o tarjeta (`h2`) | `font-display text-sm` |
| 5 | Cifras de tarjetas y filas | `font-sans text-base`–`text-lg font-bold tabular-nums` |
| — | Texto | `text-sm` · pistas `text-[11px]` |

Los controles (filtros, selector de período, pestañas) van en `text-[13px]`–`text-[15px]`: visibles por su borde y sombra, no por su tamaño.

## Forma

- Tarjetas: `rounded-2xl`, borde `line` y sombra `--shadow-card`.
- Botones y pestañas: píldora (`rounded-full`).
- Objetivos táctiles de 44 px o más en el celular.
- Movimiento: solo el que responde a una acción. Se respeta `prefers-reduced-motion`.

## Navegación

- **Escritorio:** barra superior con:
  - logo;
  - pestañas: Inicio, Mi dinero, Compartidas, Finanzas, Reportes;
  - **Registrar**;
  - ocultar saldos, Pendientes y avisos;
  - sesión;
  - menú de perfil, que incluye el tema.
- **Celular:** barra superior con el título de la vista y los íconos. Barra inferior con Inicio, Dinero, **+**, Compartidas y Finanzas. Reportes se abre desde el menú de perfil.

## El trabajo de cada vista

| Vista | Pregunta | Muestra | No muestra |
|---|---|---|---|
| Inicio | ¿Cómo voy hoy? | Libre del período, lo que vence en 7 días, lo que pide acción, saldo total | Historia, cronograma, distribución completa |
| Mi dinero | ¿Qué entró y salió? | Movimientos (lista o calendario), filtros, avance de fijos | El panel de salario de Inicio |
| Compartidas | ¿Quién le debe a quién y por qué? | Saldo por persona con avatares; primero "Lo pendiente", luego la cronología | Estadísticas |
| Finanzas | ¿Dónde está mi dinero? | Cuentas, bolsillos, traslados, descuadres, metas | Gráficas de gasto |
| Reportes | ¿Cómo voy en el tiempo? | Tendencias, categorías, puntualidad | Movimientos sueltos |
| Notificaciones y Pendientes | ¿Qué necesita mi acción? | Bandeja por urgencia, con acción directa | Información solo de lectura |
| Perfil | Mi configuración | Datos, Telegram, horario de pago, tema | — |
