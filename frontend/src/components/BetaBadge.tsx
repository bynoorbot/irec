export function BetaBadge({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-1.5 py-px font-[family-name:var(--font-geist-mono)] text-[9px] font-bold uppercase tracking-[0.14em] text-[#F59E0B] ${className}`}
      title="Beta — this feature and its ranking are still being tuned"
    >
      Beta
    </span>
  )
}
