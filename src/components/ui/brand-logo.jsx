/** The product logo on its own soft tile; `size` is the tile edge in pixels. */
export function BrandLogo({ size = 40, className = "" }) {
  return <img className={`brand-logo ${className}`.trim()} src="/brand-logo.png" alt="" width={size} height={size} draggable="false" />;
}

export default BrandLogo;
