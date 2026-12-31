# Rediseño "Fiesta" (diciembre 2026)

Qué cambió con el rediseño del front, dónde está cada versión y cómo volver al diseño anterior si hace falta.

---

## 1. Ramas

| Rama | Qué tiene | Estado |
|---|---|---|
| `main` | El rediseño completo, publicado en producción (web y bot). | Activa |
| `rediseno` | La rama donde se hizo el rediseño, por fases. Hoy apunta al mismo commit que `main` (`1eb4091`). | Histórica |
| `diseno-anterior` | `main` tal como estaba antes del rediseño (commit `1b56a62`). | Respaldo: no se toca |

El rediseño entró a `main` como avance directo (*fast-forward*), sin commit de merge: son 37 commits entre `1b56a62` y `1eb4091`.

---

## 2. Qué cambió

### Diseño
- **Sistema de diseño "Fiesta":** violeta, magenta, ámbar y coral. Letras Unbounded (títulos y cifras) y Manrope (texto). La referencia es [apps/web/design-system/MASTER.md](../apps/web/design-system/MASTER.md), con las maquetas `preview.html` y `dinero.html` en la misma carpeta.
- **Tema claro y oscuro:** se elige en el menú de la foto o en Perfil → Apariencia ("Como el equipo", Claro u Oscuro). Se guarda en el navegador y en `users/{uid}.theme`, y se aplica antes de pintar ([index.html](../apps/web/index.html)).
- **Colores por token:** los colores viven en `apps/web/src/index.css` (variables `r g b` por tema) y Tailwind los expone en `tailwind.config.ts` (`bg-s1`, `text-t2`, `border-line`, `bg-acc`…). En los `.tsx` no se escriben colores sueltos. Las excepciones son `components/ui/palette.ts` (gráficas), los colores de cuenta que elige el usuario y el degradado de familia.
- **Navegación:** barra superior con pestañas en píldora en escritorio y barra inferior con "+" en celular. Se quitó la barra lateral, el botón de mostrar u ocultar el panel lateral y el reloj de sesión (ahora es el aro de la foto).
- **Registrar:** botón fijo arriba en escritorio, tecla **N** y "+" en celular. Abren la misma hoja, que incluye "Pagar un fijo" y "Ocasional".
- **Animaciones:** solo las que responden a algo (la píldora que se desliza, la entrada de pantalla, los cambios de pestaña). Se apagan con "reducir movimiento".

### Qué muestra cada vista
| Vista | Pregunta que responde |
|---|---|
| Inicio | ¿Cómo voy hoy? Proyección al sueldo con su desglose, pagos que vienen, cronograma vertical. |
| Mi dinero | ¿Qué entró y salió? Lista "Día por día" y calendario lado a lado, pestaña Ocasionales. |
| Cuentas compartidas | ¿Quién le debe a quién? Franja cara a cara, "Lo pendiente" y Cronología. |
| Finanzas | ¿Dónde está mi dinero? Billetera, cuentas como tarjetas, metas, traslados y descuadres. |
| Reportes | ¿Cómo voy en el tiempo? Incluye la pestaña "Este período". |
| Notificaciones y Pendientes | ¿Qué pide mi acción? Agrupadas por urgencia. |
| Perfil | Configuración en cuadrícula; "Guardar" solo se activa con cambios. |

### Correcciones de lógica que llegaron con el rediseño
Estas no son de apariencia: si se vuelve al diseño anterior, **se pierden**.
- **Proyección al sueldo** (`shared/utils/projection.ts`): suma lo que te devuelven de los fijos compartidos y lo que te deben los grupos, y resta lo que debes sin reservar. Inicio y Reportes muestran la misma cifra.
- **Abono que te hacen a ti:** antes restaba la plata de tu cuenta. Ahora pregunta "¿A qué cuenta te llegó?" y la suma como ingreso "Pago recibido de…". Borrarlo quita ese ingreso.
- **Pago de un fijo compartido:** muestra la parte de cada persona, si su saldo a favor ya la cubre, y la casilla "ya me pagó su parte".
- **Corregir pagos del grupo:** monto, fecha, cuenta, notas y comprobante, como en los fijos. También se pueden corregir préstamos y deudas registradas a mano.
- **Períodos de salario:** un sueldo que llega tarde ya no deja días por fuera de los períodos.
- **Descuadre:** tipo de movimiento para cuadrar una cuenta con el banco, con su causa.

La simulación de saldos [balanceSimulation.test.ts](../apps/web/src/lib/balanceSimulation.test.ts) recorre todos los movimientos que mueven el saldo de una cuenta y verifica que el saldo coincida con los registros.

---

## 3. Cómo volver al diseño anterior

> Antes de cualquier paso: `git fetch` y revisar que no haya cambios nuevos en el remoto.

### Temporal: publicar el diseño anterior sin tocar `main`
```bash
git checkout diseno-anterior
cd apps/web && npm install && npm run build && cd ../..
npx firebase deploy --only hosting
cd workers/telegram-webhook && npx wrangler deploy   # el bot comparte apps/web/src/shared
```
Para volver al rediseño se hace lo mismo desde `main`.

### Definitivo: deshacer el rediseño en `main`
```bash
git checkout main
git revert --no-commit 1b56a62..1eb4091
git commit -m "Vuelve al diseño anterior"
git push origin main
# y luego build + deploy de hosting y del bot, como arriba
```
Así queda en el historial: se puede rehacer con otro `git revert` del commit nuevo.

### Datos al volver
- El campo `users/{uid}.theme` lo ignora el código anterior: no hace daño.
- Los abonos recibidos que se registraron con el rediseño traen `accountId: null`, `receivedAccountId` e `incomeId`. El código anterior los muestra bien, pero al borrarlos **no** quita el ingreso que crearon: habría que ajustarlo a mano.
- El código anterior vuelve a tener el error del abono que resta en vez de sumar. Hasta volver a una versión corregida, conviene no registrar desde la web pagos que otra persona te hizo.
