import type { LengthUnit } from '../stores/viewStore'

const PT_PER: Record<LengthUnit, number> = { pt: 1, mm: 72 / 25.4, in: 72 }
const DECIMALS: Record<LengthUnit, number> = { pt: 1, mm: 1, in: 2 }

export const toUnit = (pt: number, unit: LengthUnit) => pt / PT_PER[unit]
export const fromUnit = (v: number, unit: LengthUnit) => v * PT_PER[unit]
export const unitDecimals = (unit: LengthUnit) => DECIMALS[unit]
