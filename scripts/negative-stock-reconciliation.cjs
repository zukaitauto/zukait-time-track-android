'use strict';
// Quantity-only reference reconciliation. Not a live writer or valuation engine.
const CUTOFF = Date.parse('2026-12-01T00:00:00+04:00');
function reconcile(movements) {
  const balances = new Map(), seen = new Map();
  for (const m of movements) {
    const at = Date.parse(m.recordedAt);
    if (!Number.isFinite(at)) throw Error('INVALID_MOVEMENT_DATE');
    if (at < CUTOFF) continue;
    if (m.action === 'OPENING') continue; // owner-confirmed zero opening
    if (m.id == null || !m.materialId || !m.brandId) throw Error('INVALID_MOVEMENT_IDENTITY');
    const key = JSON.stringify([m.materialId,m.brandId]);
    const raw = String(m.physicalDelta);
    if (!/^-?\d+(?:\.\d{1,4})?$/.test(raw)) throw Error('INVALID_QUANTITY');
    const units = Math.round(Number(raw)*10000);
    if (!Number.isSafeInteger(units)) throw Error('INVALID_QUANTITY');
    const signature = JSON.stringify([key,at,units,m.action]);
    const id = String(m.id);
    if (seen.has(id)) {
      if (seen.get(id)!==signature) throw Error('MOVEMENT_ID_CONFLICT');
      continue;
    }
    seen.set(id,signature);
    const total=(balances.get(key)||0)+units;
    if (!Number.isSafeInteger(total)) throw Error('QUANTITY_OVERFLOW');
    balances.set(key,total);
  }
  return Array.from(balances,([key,units])=>{const [materialId,brandId]=JSON.parse(key);return {materialId,brandId,physical:units/10000};});
}
module.exports={CUTOFF,reconcile};
