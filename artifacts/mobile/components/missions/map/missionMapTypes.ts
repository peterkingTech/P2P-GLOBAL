export interface MapFeature {
  type: "Feature";
  id: string;
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: { id: string; ptype: "post" | "project"; color: string; approximate: boolean };
}

export interface MissionMapHandle {
  flyTo: (lat: number, lng: number, zoom?: number) => void;
  fit: (bbox: [number, number, number, number]) => void;
  setMe: (lat: number, lng: number) => void;
  select: (id: string | null) => void;
  pin: (lat: number, lng: number) => void;
}

export interface MissionMapProps {
  dark: boolean;
  brand: string;
  pick?: boolean;
  start?: { lat: number; lng: number; zoom: number } | null;
  features: MapFeature[];
  onReady?: () => void;
  onViewport?: (v: { bbox: [number, number, number, number]; zoom: number; center: { lat: number; lng: number } }) => void;
  onSelect?: (id: string | null, kind?: "post" | "project") => void;
  onTap?: (lat: number, lng: number) => void;
  onError?: () => void;
}
