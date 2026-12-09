import { describe, expect, it } from 'vitest';
import { caps } from '../../src/lib/caps';

describe('caps', () => {
  it('sets labels in capitals but keeps units after a number', () => {
    expect(caps('12 µm')).toBe('12 µm');
    expect(caps('<20 mK NETD')).toBe('<20 mK NETD');
    expect(caps('60 Hz')).toBe('60 Hz');
    expect(caps('Lens 4.9 mm, weight 12.5 g')).toBe('LENS 4.9 mm, WEIGHT 12.5 g');
    expect(caps('LWIR 8–14 µm')).toBe('LWIR 8–14 µm');
    expect(caps('12 µm pixel pitch')).toBe('12 µm PIXEL PITCH');
  });
  it('leaves words that merely start like a unit alone', () => {
    expect(caps('3 modes')).toBe('3 MODES');
    expect(caps('2 groups')).toBe('2 GROUPS');
    expect(caps('Onboard AI')).toBe('ONBOARD AI');
  });
  it('uses the language for capitals', () => {
    expect(caps('Тепловізор 12 µm', 'uk')).toBe('ТЕПЛОВІЗОР 12 µm');
    expect(caps('Straße', 'de')).toBe('STRASSE');
  });
});
