import type { ThumbnailGeometry } from '../utils/recentProjects';

interface ProjectThumbnailProps {
  geometry: ThumbnailGeometry;
  alt: string;
  className?: string;
}

/** Declarative vector preview of an architectural plan rendered on a subtle drafting grid */
export function ProjectThumbnail({
  geometry,
  alt,
  className = '',
}: ProjectThumbnailProps) {
  const hasShapes = geometry.shapes.length > 0;
  const patternId = `thumb-grid-${alt.replace(/[^a-z0-9]/gi, '').slice(0, 14) || 'p'}`;

  return (
    <div
      className={`relative overflow-hidden bg-[#f8fafc] dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800 ${className}`}
    >
      <svg
        viewBox={geometry.viewBox}
        role="img"
        aria-label={alt}
        className="w-full h-full block"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <pattern
            id={patternId}
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 16 0 L 0 0 0 16"
              fill="none"
              className="stroke-slate-200/80 dark:stroke-slate-800"
              strokeWidth="0.6"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />

        {hasShapes ? (
          geometry.shapes.map((s, idx) => {
            if (s.kind === 'polygon' && s.points && s.points.length >= 6) {
              return (
                <polygon
                  key={idx}
                  points={s.points.join(' ')}
                  fill={s.fill}
                  stroke={s.stroke}
                  strokeWidth={s.strokeWidth}
                  strokeOpacity={s.opacity}
                  fillOpacity={s.fill === 'none' ? 0 : s.opacity}
                  strokeDasharray={s.dashed ? '4 2.5' : undefined}
                  strokeLinejoin="round"
                />
              );
            }
            if (s.kind === 'polyline' && s.points && s.points.length >= 4) {
              return (
                <polyline
                  key={idx}
                  points={s.points.join(' ')}
                  fill="none"
                  stroke={s.stroke}
                  strokeWidth={s.strokeWidth}
                  strokeOpacity={s.opacity}
                  strokeDasharray={s.dashed ? '3 2' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            }
            if (s.kind === 'circle' && s.cx !== undefined && s.cy !== undefined && s.r !== undefined) {
              return (
                <circle
                  key={idx}
                  cx={s.cx}
                  cy={s.cy}
                  r={s.r}
                  fill={s.fill}
                  stroke={s.stroke}
                  strokeWidth={s.strokeWidth}
                  fillOpacity={s.opacity}
                  strokeOpacity={s.opacity}
                />
              );
            }
            return null;
          })
        ) : (
          <g className="text-slate-400 dark:text-slate-600">
            <rect
              x="76"
              y="46"
              width="88"
              height="56"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
            <line
              x1="120"
              y1="40"
              x2="120"
              y2="108"
              stroke="currentColor"
              strokeWidth="0.8"
              opacity="0.6"
            />
            <line
              x1="68"
              y1="74"
              x2="172"
              y2="74"
              stroke="currentColor"
              strokeWidth="0.8"
              opacity="0.6"
            />
          </g>
        )}
      </svg>
    </div>
  );
}
