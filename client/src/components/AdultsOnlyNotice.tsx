/**
 * Aviso destacado y amable de que la celebración es solo para adultos. Se muestra en el saludo (lo ve todo invitado al
 * abrir) y junto al formulario de confirmación.
 */
export function AdultsOnlyNotice({ solo }: { solo: boolean }) {
  return (
    <div
      role="note"
      className="mx-auto max-w-md rounded-[28px] border-[3px] border-gold px-6 py-7 text-center shadow-[0_18px_40px_-16px_rgb(var(--c-gold)/0.7)]"
      style={{ background: 'linear-gradient(180deg, rgb(var(--c-gold) / 0.07), rgb(var(--c-gold) / 0.2))' }}
    >
      <span className="inline-grid h-[84px] w-[84px] place-items-center rounded-full bg-gold text-on-gold shadow-[0_8px_18px_-8px_rgb(var(--c-gold))]" aria-hidden>
        <ToastIcon className="h-[50px] w-[50px]" />
      </span>
      <p className="mt-4 text-xs font-bold uppercase tracking-[0.3em] text-gold [filter:brightness(0.85)]">Con mucho cariño</p>
      <p className="mt-2 font-serif text-[2.3rem] leading-[1.05] text-ink text-balance">Una noche para adultos</p>
      <p className="mx-auto mt-3 max-w-sm font-serif text-lg leading-snug text-ink/75 text-balance">
        {solo
          ? 'Queremos mucho a los pequeños de la familia, pero esta celebración la pensamos solo para adultos. ¡Gracias por tu comprensión!'
          : 'Queremos mucho a sus pequeños, pero esta celebración la pensamos solo para adultos. ¡Gracias por su comprensión y por acompañarnos!'}
      </p>
    </div>
  );
}

/** Dos copas brindando */
function ToastIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <g transform="rotate(12 11 16)">
        <path d="M7 6h8l-.6 6.2a3.4 3.4 0 0 1-6.8 0z" />
        <path d="M7.4 9.6h7.2" strokeWidth={1.2} />
        <path d="M11 15.6v8.4M8 24h6" />
      </g>
      <g transform="rotate(-12 21 16)">
        <path d="M17 6h8l-.6 6.2a3.4 3.4 0 0 1-6.8 0z" />
        <path d="M17.4 9.6h7.2" strokeWidth={1.2} />
        <path d="M21 15.6v8.4M18 24h6" />
      </g>
      <path d="M16 2.2v2.2M13.4 3l.9 1.6M18.6 3l-.9 1.6" strokeWidth={1.4} />
    </svg>
  );
}
