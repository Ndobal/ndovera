import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// A bar of buttons (Previous / Save / Next…) kept at the bottom of the screen, over the page area
// only: it lines up with <main> (never under the sidebar), sits just above the phone menu and an
// NDOVERA support banner, and leaves a gap of its own height at the end of the page so the last
// lines are never hidden under it. It is drawn on <body>, so no page animation or blurred card
// can move it from the bottom of the screen.

function visibleHeight(element) {
  if (!element) return 0;
  const style = window.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') return 0;
  return element.getBoundingClientRect().height;
}

export default function DockedBar({ children, className = '', label = 'Page actions' }) {
  const barRef = useRef(null);
  const [place, setPlace] = useState({ left: 0, width: 0, bottom: 0, height: 0 });

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const measure = () => {
      const main = document.querySelector('main');
      const rect = main ? main.getBoundingClientRect() : { left: 0, width: window.innerWidth };
      const phoneMenu = visibleHeight(document.querySelector('.bottom-nav'));
      const banner = parseFloat(document.body.style.getPropertyValue('--support-banner')) || 0;
      const next = {
        left: Math.round(rect.left),
        width: Math.round(rect.width),
        bottom: Math.round(phoneMenu + banner),
        height: Math.round(barRef.current?.getBoundingClientRect().height || 0),
      };
      setPlace(previous => (previous.left === next.left && previous.width === next.width && previous.bottom === next.bottom && previous.height === next.height ? previous : next));
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    [document.querySelector('main'), document.querySelector('.bottom-nav'), document.body, barRef.current].forEach(element => element && observer?.observe(element));
    // The sidebar opening, the phone menu appearing or the banner coming and going.
    const timer = window.setInterval(measure, 1500);
    return () => { window.removeEventListener('resize', measure); observer?.disconnect(); window.clearInterval(timer); };
  }, []);

  const bar = (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={label}
      className={`fixed z-[60] ${className}`}
      style={{ left: place.width ? place.left : 0, width: place.width || '100%', bottom: place.bottom }}
    >
      {children}
    </div>
  );

  return (
    <>
      <div aria-hidden="true" style={{ height: place.height || 64 }} />
      {typeof document === 'undefined' ? bar : createPortal(bar, document.body)}
    </>
  );
}
