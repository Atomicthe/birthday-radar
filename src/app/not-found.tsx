import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-20 text-center">
      <p className="text-4xl">🎂</p>
      <h1 className="mt-3 text-lg font-bold">找不到這個頁面</h1>
      <Link href="/offers" className="mt-4 inline-block text-accent">去找壽星優惠 →</Link>
    </div>
  );
}
