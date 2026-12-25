export default function Avatar({ name, url, size = 36 }: { name: string; url?: string | null; size?: number }) {
  const letter = (name || "?").trim().charAt(0).toUpperCase() || "?";
  return url ? (
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full border border-line object-cover" style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-500 to-accent font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {letter}
    </span>
  );
}
