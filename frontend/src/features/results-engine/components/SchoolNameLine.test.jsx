import { fitOneLine } from './SchoolNameLine';

// jsdom has no layout, so the widths are given: text is 20px wide per px of font size / 2.
function fakeHeading(width, textLength) {
  const element = document.createElement('h1');
  Object.defineProperty(element, 'clientWidth', { get: () => width });
  Object.defineProperty(element, 'scrollWidth', { get: () => (parseFloat(element.style.fontSize) * textLength) / 2 });
  return element;
}

test('the school name shrinks to one line, and wraps only when it is too long even at the smallest size', () => {
  const short = fakeHeading(600, 20);
  fitOneLine(short, 30, 14);
  expect([short.style.fontSize, short.style.whiteSpace]).toEqual(['30px', 'nowrap']);

  const longer = fakeHeading(600, 60);
  fitOneLine(longer, 30, 14);
  expect([longer.style.fontSize, longer.style.whiteSpace]).toEqual(['20px', 'nowrap']);

  const tooLong = fakeHeading(600, 120);
  fitOneLine(tooLong, 30, 14);
  expect([tooLong.style.fontSize, tooLong.style.whiteSpace]).toEqual(['14px', 'normal']);
});
