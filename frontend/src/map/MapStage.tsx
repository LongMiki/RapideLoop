import type { ReactNode } from 'react';
import { TwinCanvas } from './TwinCanvas';
import { MapLabelLayer } from './MapLabels';
import { FloorRail, MapEmptyState, MapFilterChip, MapTools, ModeSwitch, SourceChip } from './MapChrome';
import { RescueRouteChip } from './RescueRouteChip';

export function MapStage({ children }: { children?: ReactNode }) {
  return (
    <section className="map-stage" aria-label="室内数字孪生地图">
      <TwinCanvas />
      <div className="map-stage__vignette" aria-hidden="true" />
      <MapLabelLayer />
      <SourceChip />
      <MapFilterChip />
      <FloorRail />
      <MapTools />
      <ModeSwitch />
      <MapEmptyState />
      <RescueRouteChip />
      <div className="map-context">{children}</div>
    </section>
  );
}
