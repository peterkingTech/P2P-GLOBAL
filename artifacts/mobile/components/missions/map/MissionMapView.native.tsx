import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { WebView } from "react-native-webview";
import { missionMapHtml } from "@/lib/missionMapHtml";
import type { MissionMapHandle, MissionMapProps } from "./missionMapTypes";

// iOS/Android: the Missions map page runs in a WebView (no native map SDK, no extra app permissions).
const MissionMapView = forwardRef<MissionMapHandle, MissionMapProps>(function MissionMapView(
  { dark, brand, pick, start, features, onReady, onViewport, onSelect, onTap, onError }, ref,
) {
  const web = useRef<WebView>(null);
  const [ready, setReady] = useState(false);
  // The page is built once per theme; later changes go in as messages (start position only matters at load).
  const html = useMemo(() => missionMapHtml({ dark, brand, pick, start }), [dark, brand, pick]); // eslint-disable-line react-hooks/exhaustive-deps
  const post = (m: Record<string, unknown>) => web.current?.injectJavaScript(`window.__p2p && window.__p2p(${JSON.stringify(m)}); true;`);
  useImperativeHandle(ref, () => ({
    flyTo: (lat, lng, zoom) => post({ type: "flyTo", lat, lng, zoom: zoom ?? null }),
    fit: (bbox) => post({ type: "fit", bbox }),
    setMe: (lat, lng) => post({ type: "me", lat, lng }),
    select: (id) => post({ type: "select", id }),
    pin: (lat, lng) => post({ type: "pin", lat, lng }),
  }));
  useEffect(() => { if (ready) post({ type: "points", features }); }, [ready, features]);
  return (
    <WebView
      ref={web}
      style={styles.web}
      source={{ html, baseUrl: "https://p2p.global/" }}
      originWhitelist={["*"]}
      javaScriptEnabled
      domStorageEnabled
      cacheEnabled
      setSupportMultipleWindows={false}
      onMessage={(e) => {
        let m: any; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
        if (m.type === "ready") { setReady(true); onReady?.(); }
        else if (m.type === "viewport") onViewport?.(m);
        else if (m.type === "select") onSelect?.(m.id ?? null, m.kind);
        else if (m.type === "tap") onTap?.(m.lat, m.lng);
        else if (m.type === "error") onError?.();
      }}
      onError={() => onError?.()}
    />
  );
});

const styles = StyleSheet.create({ web: { flex: 1, backgroundColor: "transparent" } });
export default MissionMapView;
