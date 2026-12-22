"use client";

import { useState } from "react";

const BOOKS = [
  { name: "Newspaper", stubs: 3 },
  { name: "Gym", stubs: 6 },
  { name: "Design app", stubs: 4 },
];
const TOTAL = BOOKS.reduce((n, b) => n + b.stubs, 0);

/** Lets a visitor overcharge one subscription and see who pays, with and without separate budgets. */
export function BudgetDemo() {
  const [shared, setShared] = useState(false);
  const [charges, setCharges] = useState(1);
  const own = BOOKS[0]!.stubs;
  const refused = !shared && charges > own;
  const empty = shared && charges >= TOTAL;
  const taken = shared ? charges : Math.min(charges, own);

  const message = refused
    ? "Refused. The newspaper's own budget is used up, and the other two are untouched."
    : shared && taken > own
      ? `The newspaper has now taken ${taken - own} ${taken - own === 1 ? "payment" : "payments"} meant for something else.`
      : `The newspaper has taken ${taken} of its ${own} payments.`;

  const books = BOOKS.map((book, i) => ({ ...book, first: BOOKS.slice(0, i).reduce((n, b) => n + b.stubs, 0) }));

  return (
    <section aria-label="Try it: charge the newspaper" className="panel grid gap-5 p-5 sm:p-6">
      <div role="radiogroup" aria-label="How budgets work" className="grid grid-cols-2 gap-1 rounded-xl bg-ground p-1">
        {[
          [false, "Separate budgets"],
          [true, "One shared allowance"],
        ].map(([value, label]) => (
          <button
            key={String(label)}
            role="radio"
            aria-checked={shared === value}
            onClick={() => {
              setShared(value as boolean);
              setCharges(1);
            }}
            className={`min-h-11 rounded-lg px-2 text-[0.95rem] font-semibold ${shared === value ? "bg-surface shadow-sm" : "text-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-4">
        {books.map((book) => (
          <div key={book.name} className="grid gap-1.5">
            <span className="font-semibold">{book.name}</span>
            <div className="stubs" aria-hidden>
              {Array.from({ length: book.stubs }, (_, i) => {
                const gone = book.first + i < taken;
                return (
                  <span key={i} className={`stub ${gone ? (book.first > 0 ? "stub-stolen" : "stub-used") : ""}`}>
                    {gone ? null : i + 1}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <p role="status" className={`min-h-12 ${refused ? "text-ok" : shared && taken > own ? "text-bad" : "text-muted"}`}>
        {message}
      </p>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-main flex-1" disabled={empty} onClick={() => setCharges((n) => n + 1)}>
          Charge the newspaper again
        </button>
        <button className="btn" onClick={() => setCharges(1)}>
          Reset
        </button>
      </div>
    </section>
  );
}
