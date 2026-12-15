import { Redirect, useGlobalSearchParams, useLocalSearchParams } from "expo-router";
import { resolveSharePath } from "@/lib/smartLinks";

// Smart Share Link arriving inside the app (web app, or a link the native intent didn't rewrite): go straight to
// the content. This is a redirect only — no preview page, nothing is shown here (owner brief 2026-12-15).
export default function ShareLinkRedirect() {
  const { rest } = useLocalSearchParams<{ rest: string[] }>();
  const { t } = useGlobalSearchParams<{ t?: string }>();
  const parts = Array.isArray(rest) ? rest : rest ? [String(rest)] : [];
  const target = resolveSharePath(`/share/${parts.map(encodeURIComponent).join("/")}${t ? `?t=${encodeURIComponent(String(t))}` : ""}`) ?? "/";
  return <Redirect href={target as any} />;
}
