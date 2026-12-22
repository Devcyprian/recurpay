/**
 * A subscription drawn as a booklet of stubs: one stub is one payment the
 * subscriber has allowed. Used ones are torn out.
 */
export function Stubs({ used = 0, left, size = "md", max = 24 }: { used?: number; left: number; size?: "sm" | "md"; max?: number }) {
  const shownUsed = Math.min(used, Math.max(0, max - Math.min(left, max)));
  const shownLeft = Math.min(left, max - shownUsed);
  const hidden = left - shownLeft;
  const label = `${left} ${left === 1 ? "payment" : "payments"} left${used ? `, ${used} taken` : ""}`;
  return (
    <div className={`stubs stubs-${size}`} role="img" aria-label={label}>
      {Array.from({ length: shownUsed }, (_, i) => (
        <span key={`u${i}`} className="stub stub-used" />
      ))}
      {Array.from({ length: shownLeft }, (_, i) => (
        <span key={`l${i}`} className="stub">
          {size === "md" ? used + i + 1 : null}
        </span>
      ))}
      {hidden > 0 && <span className="self-center pl-1 text-sm text-muted">+{hidden}</span>}
    </div>
  );
}
