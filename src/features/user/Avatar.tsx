// Poza de profil rotundă; fără poză, inițiala numelui pe un gradient.

export function Avatar({
  name,
  url,
  size = 40,
  className = '',
}: {
  name: string
  url?: string | null
  size?: number
  className?: string
}) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) }
  if (url) {
    return <img src={url} alt="" style={style} className={`shrink-0 rounded-full object-cover ${className}`} />
  }
  return (
    <span
      style={style}
      className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-accent-2 font-black text-white ${className}`}
      aria-hidden
    >
      {name.trim().slice(0, 1).toUpperCase() || '?'}
    </span>
  )
}
