import Link from "next/link";

export default function NotFound() {
  return (
    <div className="wrap grid justify-items-start gap-4 py-16">
      <h1 className="text-4xl">There is no page here</h1>
      <p className="text-muted">The link may be mistyped, or the page may have moved.</p>
      <Link href="/" className="btn">
        Go to the start page
      </Link>
    </div>
  );
}
