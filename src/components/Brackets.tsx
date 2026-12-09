/** Four corner ticks that close onto the parent (.lock) on hover, focus and reveal. */
export function Brackets({ variant, className = '' }: { variant?: 'lock' | 'heat' | 'always'; className?: string }) {
  const cls = ['brk', variant === 'lock' ? 'brk--lock' : '', variant === 'heat' ? 'brk--heat' : '', variant === 'always' ? 'brk--always' : '', className]
    .filter(Boolean)
    .join(' ');
  return (
    <span className={cls} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
