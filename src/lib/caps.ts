// Capitals for telemetry labels, without breaking units. CSS `text-transform: uppercase` turns "12 µm" into
// "12 ΜM" (read: 12 MM), "<20 mK" into "<20 MK", "60 Hz" into "60 HZ" and "12.5 g" into "12.5 G": a unit right
// after a number keeps its case here, everything else is set in capitals.

const UNIT = /(\d(?:[\d.,]*\d)?[\s\u00a0\u202f]?)(µm|μm|nm|mm|cm|mK|kHz|MHz|GHz|Hz|µs|ms|mW|mAh|mA|kg|g|°C)(?![\p{L}\d])/gu;

export function caps(text: string, lang?: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(UNIT)) {
    out += text.slice(last, m.index).toLocaleUpperCase(lang) + m[1] + m[2];
    last = (m.index ?? 0) + m[0].length;
  }
  return out + text.slice(last).toLocaleUpperCase(lang);
}
