"use client";

export function Pager({ offset, limit, total, onChange }: { offset: number; limit: number; total: number; onChange: (offset: number) => void }) {
  if (total <= limit) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <button className="btn" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
        Newer
      </button>
      <span className="text-sm text-muted">
        {offset + 1}–{Math.min(offset + limit, total)} of {total}
      </span>
      <button className="btn" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>
        Older
      </button>
    </div>
  );
}
