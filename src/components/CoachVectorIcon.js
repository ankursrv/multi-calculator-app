import React from 'react';
import Svg, { Rect, Circle, Path } from 'react-native-svg';

/**
 * CoachVectorIcon
 * A distinct, authentic Indian Railways passenger coach icon
 * featuring coach body, windows, bogie wheels, and rail coupling.
 */
export default function CoachVectorIcon({ size = 16, color = '#10B981' }) {
  const width = Math.round(size * 1.35);
  const height = size;

  return (
    <Svg width={width} height={height} viewBox="0 0 24 18" fill="none">
      {/* Coach Main Body */}
      <Rect
        x={1.5}
        y={2}
        width={21}
        height={10.5}
        rx={2.2}
        stroke={color}
        strokeWidth={1.5}
      />
      {/* Coach Windows */}
      <Rect x={4} y={4.5} width={3.2} height={3.2} rx={0.6} fill={color} />
      <Rect x={10.4} y={4.5} width={3.2} height={3.2} rx={0.6} fill={color} />
      <Rect x={16.8} y={4.5} width={3.2} height={3.2} rx={0.6} fill={color} />
      {/* Bogie Wheels */}
      <Circle cx={5.8} cy={14.8} r={1.8} fill={color} />
      <Circle cx={18.2} cy={14.8} r={1.8} fill={color} />
      {/* Coupler buffers / Track line */}
      <Path d="M 0 16.5 L 24 16.5" stroke={color} strokeWidth={0.9} strokeLinecap="round" />
    </Svg>
  );
}
