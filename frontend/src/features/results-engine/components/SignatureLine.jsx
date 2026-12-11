import React from 'react';

/**
 * A signature on a printed document: the signer's uploaded signature centred above the line (when they
 * have one), then the label and their name. With no image the line stays empty, for a pen.
 * Printed paper is white, so the colours are fixed.
 */
export default function SignatureLine({ signature, label, extra = '', compact = false }) {
  const url = String(signature?.url || '');
  const name = String(signature?.name || '').trim();
  return (
    <div className={compact ? 'inline-block min-w-[10rem] text-right' : ''}>
      {/* The signature sits in the middle of the line, whatever the line's width. */}
      <div className={`${compact ? 'h-10' : 'mt-2 h-12'} flex items-end justify-center`}>
        {url ? <img src={url} alt={`${label}${name ? ` (${name})` : ''}`} crossOrigin="anonymous" className={`${compact ? 'max-h-10' : 'max-h-12'} max-w-[12rem] object-contain`} /> : null}
      </div>
      <p className="border-t border-dashed border-[#94a3b8] pt-1 text-xs text-[#475569]">
        {label}{name ? ` · ${name}` : ''}{signature?.title ? `, ${signature.title}` : ''}{extra}
      </p>
    </div>
  );
}
