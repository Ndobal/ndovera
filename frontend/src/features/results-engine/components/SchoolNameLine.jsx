import React, { useLayoutEffect, useRef } from 'react';

// The school's name on the result in one line: the text shrinks (down to `min` px) until it fits
// the space beside the logo, and only a name too long even at that size wraps onto two lines.
// Measured in the browser, so it fits the phone screen and the page; printing measures it again
// on the paper's width (printElement calls fitOneLine for every [data-fit-line]).

/** Fit one element's text on one line between max and min px; wrap when it cannot. */
export function fitOneLine(element, max, min) {
  if (!element) return;
  const width = element.clientWidth;
  if (!width) return;
  element.style.whiteSpace = 'nowrap';
  let size = max;
  element.style.fontSize = `${size}px`;
  while (size > min && element.scrollWidth > width) {
    size -= 1;
    element.style.fontSize = `${size}px`;
  }
  element.style.whiteSpace = element.scrollWidth > width ? 'normal' : 'nowrap';
}

/** Re-fit every one-line name inside a document (used on the print copy). */
export function fitAllOneLine(root) {
  root?.querySelectorAll?.('[data-fit-line]').forEach(element => {
    fitOneLine(element, Number(element.getAttribute('data-fit-max')) || 30, Number(element.getAttribute('data-fit-min')) || 14);
  });
}

// Font size and wrapping are set on the element by fitOneLine (not by React), so a re-render of
// the card does not undo the fit.
export default function SchoolNameLine({ name, max = 30, min = 15, className = '', style = {}, children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const fit = () => fitOneLine(element, max, min);
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [name, max, min]);

  return (
    <h1 ref={ref} data-fit-line="" data-fit-max={max} data-fit-min={min} className={`overflow-hidden ${className}`} style={{ lineHeight: 1.15, ...style }}>
      {children || name}
    </h1>
  );
}
