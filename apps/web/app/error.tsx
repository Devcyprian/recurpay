"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="wrap grid justify-items-start gap-4 py-16">
      <h1 className="text-4xl">This page stopped working</h1>
      <p className="text-muted">Nothing was charged because of this. Try loading it again.</p>
      <button className="btn btn-main" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
