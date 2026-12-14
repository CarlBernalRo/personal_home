/**
 * Shares the receipts of fixed-expense payments with whoever already sees the payment (family members and, when someone
 * else paid, the expense's owner). Only the app of whoever uploaded a receipt may change who sees it; this does it for
 * everybody at once, with admin permissions, without waiting for each person to open the updated app.
 *
 * Only adds permissions: nothing is deleted and no amount, date or balance changes. Safe to run any number of times.
 *
 * Needs a Firebase CLI session ("firebase login"). By default it only LISTS what it would change;
 * nothing is written until you pass --apply.
 *
 * Run with:
 *   node scripts/compartir-comprobantes.mjs           (dry run)
 *   node scripts/compartir-comprobantes.mjs --apply   (writes)
 */

import { readFileSync, existsSync } from 'fs'
import { resolve } from 'path'
import os from 'os'

const APPLY = process.argv.includes('--apply')

const PROJECT_ID = 'personalhome-3ee06'
const DB = `projects/${PROJECT_ID}/databases/(default)`
const BASE = `https://firestore.googleapis.com/v1/${DB}/documents`

function getToken() {
  const configPath = resolve(os.homedir(), '.config', 'configstore', 'firebase-tools.json')
  if (!existsSync(configPath)) throw new Error('No hay sesión de Firebase CLI. Ejecuta "firebase login".')
  const token = JSON.parse(readFileSync(configPath, 'utf8')).tokens?.access_token
  if (!token) throw new Error('Sin access_token. Ejecuta "firebase login --reauth".')
  return token
}
const headers = { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' }

async function api(url, options = {}, { missingOk = false } = {}) {
  const res = await fetch(url, { headers, ...options })
  if (missingOk && res.status === 404) return null
  const data = await res.json()
  const err = Array.isArray(data) ? data.find((r) => r.error)?.error : data.error
  if (err) throw new Error(`Firestore [${err.code}]: ${err.message}`)
  return data
}

const strings = (v) => (v?.arrayValue?.values ?? []).map((x) => x.stringValue).filter(Boolean)
const asArray = (uids) => ({ arrayValue: { values: uids.map((u) => ({ stringValue: u })) } })

const rows = await api(`${BASE}:runQuery`, {
  method: 'POST',
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'fixedExpensePayments' }] } }),
})
const payments = rows.filter((r) => r.document).map((r) => r.document).filter((d) => d.fields.attachmentId?.stringValue)

const writes = []
let shared = 0
let gone = 0
for (const p of payments) {
  const id = p.fields.attachmentId.stringValue
  const owner = p.fields.userId?.stringValue
  // only these two fields: the picture itself is not downloaded
  const receipt = await api(`${BASE}/attachments/${id}?mask.fieldPaths=userId&mask.fieldPaths=sharedWith`, {}, { missingOk: true })
  if (!receipt) { gone++; continue }
  const uploader = receipt.fields?.userId?.stringValue
  const viewers = strings(p.fields.sharedWith)
  const has = strings(receipt.fields?.sharedWith)
  const add = [...new Set([owner, ...viewers])].filter((u) => u && u !== uploader && !has.includes(u))
  if (add.length === 0) continue
  shared++
  console.log(`· ${p.fields.concept?.stringValue ?? 'Pago'} (${p.fields.month?.stringValue ?? '?'}): compartir con ${add.length} persona(s)`)
  writes.push({
    transform: { document: receipt.name, fieldTransforms: [{ fieldPath: 'sharedWith', appendMissingElements: asArray(add).arrayValue }] },
    currentDocument: { exists: true },
  })
  // what the app keeps on the payment to know who it already shared the receipt with (and take it away if that changes)
  if (uploader === owner) {
    writes.push({
      update: { name: p.name, fields: { receiptShare: { mapValue: { fields: { id: { stringValue: id }, uids: asArray(viewers) } } } } },
      updateMask: { fieldPaths: ['receiptShare'] },
      currentDocument: { exists: true },
    })
  }
}

console.log(`\n${payments.length} pago(s) con comprobante revisados${gone ? `, ${gone} con la imagen ya borrada` : ''}.`)
if (shared === 0) {
  console.log('Nada que compartir.')
  process.exit(0)
}
if (!APPLY) {
  console.log(`Simulación: se compartirían ${shared} comprobante(s). Agrega --apply para escribirlo.`)
  process.exit(0)
}

for (let i = 0; i < writes.length; i += 400) {
  await api(`${BASE}:commit`, { method: 'POST', body: JSON.stringify({ writes: writes.slice(i, i + 400) }) })
}
console.log(`✓ ${shared} comprobante(s) compartido(s).`)
