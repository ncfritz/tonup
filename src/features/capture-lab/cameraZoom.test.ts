import { mostZoom, zoomLabel, zoomPresets, zoomProp } from './cameraZoom';

// An iPhone 16 Pro's triple camera: 1× is the device's 2 (0.5× is the ultra-wide), 5× at 10.
const pro = { wide: 2, max: 135, lenses: [5] };
// One lens only.
const plain = { wide: 1, max: 16, lenses: [] };

describe('zooming the session camera', () => {
  it('turns a × into expo-camera’s zoom, which the device sets as wide · (max/wide)^zoom', () => {
    for (const x of [1, 2, 5, 7.5]) {
      const z = zoomProp(x, pro);
      expect(pro.wide * (pro.max / pro.wide) ** z).toBeCloseTo(pro.wide * x);
    }
    expect(zoomProp(1, plain)).toBe(0);
    // Kept between 1× and the most.
    expect(zoomProp(0.5, pro)).toBe(0);
    expect(zoomProp(50, pro)).toBeCloseTo(zoomProp(10, pro));
    expect(zoomProp(3, { wide: 1, max: 1, lenses: [] })).toBe(0);
  });

  it('offers 1×, 2× and each lens, up to 10× or the camera’s most', () => {
    expect(zoomPresets(pro)).toEqual([1, 2, 5]);
    expect(zoomPresets(plain)).toEqual([1, 2]);
    expect(zoomPresets({ wide: 1, max: 1.5, lenses: [] })).toEqual([1]);
    expect(mostZoom(pro)).toBe(10);
    expect(mostZoom({ wide: 1, max: 4, lenses: [] })).toBe(4);
  });

  it('labels a zoom as the Camera app does', () => {
    expect(zoomLabel(1)).toBe('1×');
    expect(zoomLabel(2.43)).toBe('2.4×');
    expect(zoomLabel(4.98)).toBe('5×');
  });
});
