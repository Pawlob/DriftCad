export const DRIFTCAD_LOGO_SRC = '/assets/aistudio/driftcad_fcb4c9c8.png';

interface DriftcadLogoProps {
  /** Pixel size for the square brand mark. */
  size?: number;
  className?: string;
  alt?: string;
}

/** Shared Driftcad geometric brand mark loaded directly from the uploaded logo asset. */
export function DriftcadLogo({
  size = 28,
  className = '',
  alt = 'Driftcad logo',
}: DriftcadLogoProps) {
  return (
    <img
      src={DRIFTCAD_LOGO_SRC}
      alt={alt}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`rounded-md object-cover shrink-0 select-none bg-[#08101c] ${className}`}
      draggable={false}
    />
  );
}
