import { Circle, Diamond, Square, Triangle, type Icon } from '@phosphor-icons/react';
import type { Severity } from '@/types';
import { SEVERITY_META, severityClass, type SeverityShape } from '@/lib/severity';

const SHAPES: Record<SeverityShape, Icon> = {
  diamond: Diamond,
  triangle: Triangle,
  square: Square,
  circle: Circle
};

export function SeverityGlyph({
  severity,
  size = 16,
  className = ''
}: {
  severity: Severity | null | undefined;
  size?: number;
  className?: string;
}) {
  if (!severity) {
    return (
      <span className={`severity-glyph severity-none ${className}`.trim()} data-severity="none" aria-hidden="true">
        <Circle size={size} weight="regular" />
      </span>
    );
  }
  const IconComponent = SHAPES[SEVERITY_META[severity].shape];
  return (
    <span className={`severity-glyph ${severityClass(severity)} ${className}`.trim()} data-severity={severity} aria-hidden="true">
      <IconComponent size={size} weight="fill" />
    </span>
  );
}
