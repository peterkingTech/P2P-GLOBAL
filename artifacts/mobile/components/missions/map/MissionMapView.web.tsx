import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { missionMapHtml } from "@/lib/missionMapHtml";
import type { MissionMapHandle, MissionMapProps } from "./missionMapTypes";

// Web: the same Missions map page in an iframe (srcDoc), talking through postMessage.
const MissionMapView = forwardRef<MissionMapHandle, MissionMapProps>(function MissionMapView(
  { dark, brand, pick, start, features, onReady, onViewport, onSelect, onTap, onError }, ref,
) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const html = useMemo(() => missionMapHtml({ dark, brand, pick, start }), [dark, brand, pick]); // eslint-disable-line react-hooks/exhaustive-deps
  const post = (m: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ __p2pin: 1, ...m }, "*");
  useImperativeHandle(ref, () => ({
    flyTo: (lat, lng, zoom) => post({ type: "flyTo", lat, lng, zoom: zoom ?? null }),
    fit: (bbox) => post({ type: "fit", bbox }),
    setMe: (lat, lng) => post({ type: "me", lat, lng }),
    select: (id) => post({ type: "select", id }),
    pin: (lat, lng) => post({ type: "pin", lat, lng }),
  }));
  const handlers = useRef({ onReady, onViewport, onSelect, onTap, onError });
  handlers.current = { onReady, onViewport, onSelect, onTap, onError };
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const m = e.data as any;
      if (!m || !m.__p2pmap) return;
      const h = handlers.current;
      if (m.type === "ready") { setReady(true); h.onReady?.(); }
      else if (m.type === "viewport") h.onViewport?.(m);
      else if (m.type === "select") h.onSelect?.(m.id ?? null, m.kind);
      else if (m.type === "tap") h.onTap?.(m.lat, m.lng);
      else if (m.type === "error") h.onError?.();
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);
  useEffect(() => { if (ready) post({ type: "points", features }); }, [ready, features]);
  return React.createElement("iframe", {
    ref: frame, srcDoc: html, title: "Missions map",
    style: { border: 0, width: "100%", height: "100%", display: "block", flex: 1 },
    allow: "geolocation",
  });
});

export default MissionMapView;
