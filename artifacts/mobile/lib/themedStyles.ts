// A style sheet that follows the selected theme (owner brief 2026-12-09). Wrap a module-level StyleSheet.create:
//   const styles = themedStyles(() => StyleSheet.create({ card: { backgroundColor: colors.card } }));
// The factory runs again whenever the theme changes (colors is live — constants/colors.ts), and `styles.card`
// always returns the current theme's style. Spreading and `in` work too.
import { liveVersion } from "@/lib/liveColors";

export function themedStyles<T extends object>(factory: () => T): T {
  let cache: T | null = null;
  let at = -1;
  const current = (): T => { const v = liveVersion(); if (!cache || at !== v) { cache = factory(); at = v; } return cache; };
  return new Proxy({} as T, {
    get: (_t, p) => (current() as Record<string | symbol, unknown>)[p],
    has: (_t, p) => p in current(),
    ownKeys: () => Reflect.ownKeys(current()),
    getOwnPropertyDescriptor: (_t, p) => { const d = Reflect.getOwnPropertyDescriptor(current(), p); return d ? { ...d, configurable: true } : undefined; },
  });
}
