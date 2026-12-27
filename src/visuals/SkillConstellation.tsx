// =============================================================================
// src/visuals/SkillConstellation.tsx
// Interactive SVG 6-axis radar/constellation chart mapping discrete 0..4 bands.
// Strictly isolated from API/shared domain layers.
// =============================================================================

import { motion, useReducedMotion } from 'motion/react';
import React, { useState } from 'react';

export interface SkillAxisDatum {
  readonly key: string;
  readonly label: string;
  readonly value: number; // 0..4 (integer or longitudinal average)
  readonly bandLabel: string;
}

export interface SkillConstellationProps {
  axes: readonly SkillAxisDatum[];
  size?: number;
}

export const SkillConstellation: React.FC<SkillConstellationProps> = ({
  axes,
  size = 280,
}) => {
  const prefersReduced = useReducedMotion();
  const [hovered, setHovered] = useState<SkillAxisDatum | null>(null);

  const cx = size / 2;
  const cy = size / 2;
  const maxRadius = size * 0.34;
  const rings = [1, 2, 3, 4];

  const pointFor = (idx: number, level: number) => {
    const angle = (Math.PI * 2 * idx) / axes.length - Math.PI / 2;
    const r = (Math.max(0, Math.min(4, level)) / 4) * maxRadius;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  const polygonPoints = axes
    .map((a, idx) => {
      const p = pointFor(idx, a.value);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="flex flex-col items-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible"
        role="img"
        aria-label="6-axis reasoning skill constellation"
      >
        {/* Concentric rings (1..4) */}
        {rings.map((ring) => {
          const ringPoints = axes
            .map((_, idx) => {
              const p = pointFor(idx, ring);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polygon
              key={ring}
              points={ringPoints}
              fill="none"
              stroke="rgba(243, 239, 230, 0.1)"
              strokeWidth={ring === 4 ? 1.2 : 0.8}
              strokeDasharray={ring === 4 ? undefined : '3 3'}
            />
          );
        })}

        {/* Axis spokes + labels */}
        {axes.map((axis, idx) => {
          const outer = pointFor(idx, 4);
          const labelPos = pointFor(idx, 4.95);
          return (
            <g key={axis.key}>
              <line
                x1={cx}
                y1={cy}
                x2={outer.x}
                y2={outer.y}
                stroke="rgba(243, 239, 230, 0.12)"
                strokeWidth={0.9}
              />
              <text
                x={labelPos.x}
                y={labelPos.y}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-[#c6c0b4] text-[11px] font-medium"
              >
                {axis.label}
              </text>
            </g>
          );
        })}

        {/* Data constellation polygon */}
        <motion.polygon
          initial={prefersReduced ? false : { opacity: 0, scale: 0.7 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.55, ease: 'easeOut' }}
          style={{ transformOrigin: `${cx}px ${cy}px` }}
          points={polygonPoints}
          fill="rgba(192, 132, 252, 0.18)"
          stroke="rgba(192, 132, 252, 0.85)"
          strokeWidth={2}
        />

        {/* Interactive vertices */}
        {axes.map((axis, idx) => {
          const p = pointFor(idx, axis.value);
          const isHovered = hovered?.key === axis.key;
          return (
            <g
              key={axis.key}
              onMouseEnter={() => setHovered(axis)}
              onMouseLeave={() => setHovered(null)}
              className="cursor-pointer"
            >
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 6.5 : 4.5}
                fill={isHovered ? '#f3efe6' : '#c084fc'}
                stroke="#07090e"
                strokeWidth={1.5}
              />
            </g>
          );
        })}
      </svg>

      {/* Hover detail readout */}
      <div className="mt-2 h-6 text-center text-xs text-[#c6c0b4]">
        {hovered ? (
          <span>
            <strong className="text-[#f3efe6]">{hovered.label}:</strong>{' '}
            {hovered.bandLabel}{' '}
            <span className="font-mono-code text-violet-300">
              ({hovered.value.toFixed(hovered.value % 1 === 0 ? 0 : 1)}/4)
            </span>
          </span>
        ) : (
          <span className="text-[#878279]">
            Hover any constellation node to inspect tier
          </span>
        )}
      </div>
    </div>
  );
};
