// Bare barrel for `tsc` only (same pattern as components/growth/TreeModelViewer.tsx): Metro resolves
// MissionMapView.native.tsx / MissionMapView.web.tsx at bundle time.
export { default } from "./MissionMapView.web";
export type { MissionMapHandle, MissionMapProps, MapFeature } from "./missionMapTypes";
