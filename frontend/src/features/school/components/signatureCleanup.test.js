import { removePaper } from './signatureCleanup';

function photo(width, height, paperAt, inkBox) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const inInk = x >= inkBox.x && x < inkBox.x + inkBox.w && y >= inkBox.y && y < inkBox.y + inkBox.h;
      const value = inInk ? 40 : paperAt(x, y);
      data[i] = value; data[i + 1] = value; data[i + 2] = value; data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

test('the paper becomes transparent, the ink stays, and the box hugs the ink', () => {
  const image = photo(120, 60, () => 235, { x: 40, y: 20, w: 30, h: 4 });
  const box = removePaper(image);
  expect(image.data[3]).toBe(0); // corner: paper
  expect(image.data[(22 * 120 + 50) * 4 + 3]).toBe(255); // ink
  expect(box).toEqual({ x: 32, y: 12, width: 46, height: 20 });
});

test('a shadow across the photo is still paper', () => {
  // Paper fades from 240 on the left to 150 on the right (a phone held over the page).
  const image = photo(240, 60, x => Math.round(240 - (x / 239) * 90), { x: 100, y: 28, w: 40, h: 3 });
  removePaper(image);
  expect(image.data[(5 * 240 + 230) * 4 + 3]).toBe(0); // shaded paper
  expect(image.data[(29 * 240 + 120) * 4 + 3]).toBeGreaterThan(200); // ink
});

test('a blank page has no signature', () => {
  expect(removePaper(photo(50, 50, () => 230, { x: 0, y: 0, w: 0, h: 0 }))).toBeNull();
});
