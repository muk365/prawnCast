export type LengthUnit = 'm' | 'ft';

export const METERS_TO_FEET = 3.28084;

/** Converts a linear measurement in metres into the target display unit (`m` or `ft`). */
export function metersToUnit(meters: number, unit: LengthUnit): number {
  return unit === 'ft' ? meters * METERS_TO_FEET : meters;
}

/** Formats a metre measurement with unit suffix (`"1.4 m"` or `"4.6 ft"`). */
export function formatLength(
  meters: number,
  unit: LengthUnit,
  decimalsM = 1,
  decimalsFt?: number
): string {
  const val = metersToUnit(meters, unit);
  const dec =
    unit === 'ft'
      ? decimalsFt ?? (Math.abs(val) >= 100 && decimalsM <= 1 ? 0 : decimalsM)
      : decimalsM;
  return `${val.toFixed(dec)} ${unit}`;
}

/** Formats a compact value with no space before the unit (`"14m"` / `"46ft"`, `"1.2m"` / `"3.9ft"`). */
export function formatLengthCompact(
  meters: number,
  unit: LengthUnit,
  decimalsM = 1,
  decimalsFt?: number
): string {
  const val = metersToUnit(meters, unit);
  const dec = unit === 'ft' ? decimalsFt ?? decimalsM : decimalsM;
  return `${val.toFixed(dec)}${unit}`;
}

function formatConvertedNumber(
  numStr: string,
  converted: number,
  keepPlus: boolean
): string {
  const origDec = numStr.includes('.') ? numStr.split('.')[1].length : 0;
  const dec =
    origDec >= 2
      ? 2
      : origDec === 0 || Math.abs(converted) >= 100
        ? 0
        : 1;
  const fixed = converted.toFixed(dec);
  if (keepPlus && converted > 0 && !fixed.startsWith('+')) {
    return `+${fixed}`;
  }
  return fixed;
}

/**
 * Converts metric length/depth/height/rate substrings inside descriptive engine strings
 * (e.g., `"13.8 m CD"`, `"0.4m eff. swell"`, `"+0.42 m/hr"`, `"8–35 m"`) to feet when `unit === 'ft'`.
 * Leaves `mm`, `min`, `km/h`, `ms`, and other non-metre tokens untouched.
 */
export function formatMetricText(text: string, unit: LengthUnit): string {
  if (unit === 'm' || !text) return text;

  const withRanges = text.replace(
    /(-?\d+(?:\.\d+)?)\s*([–-])\s*(-?\d+(?:\.\d+)?)(\s*)m(?![a-zA-Z])/g,
    (_, a: string, sep: string, b: string, sp: string) => {
      const ftA = metersToUnit(Number(a), 'ft');
      const ftB = metersToUnit(Number(b), 'ft');
      return `${formatConvertedNumber(a, ftA, false)}${sep}${formatConvertedNumber(b, ftB, false)}${sp}ft`;
    }
  );

  return withRanges.replace(
    /([+-]?\d+(?:\.\d+)?)(\s*)m(?![a-zA-Z])/g,
    (_, num: string, sp: string) => {
      const valM = Number(num);
      const ft = metersToUnit(valM, 'ft');
      return `${formatConvertedNumber(num, ft, num.startsWith('+'))}${sp}ft`;
    }
  );
}
