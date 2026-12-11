import React from "react";
import Svg, { Path } from "react-native-svg";
import type { ColorValue } from "react-native";

// The Bible tab icon (owner 2026-12-11: "a modern icon … like a real bible icon"): a closed Bible with a cross on the
// cover, page edges along the bottom and a ribbon bookmark. P2P's own drawing (24 × 24 grid, rounded strokes like the
// other tab icons). Outline when the tab is not selected; a solid cover with the cross cut out when it is.
// The iPhone native tab bar uses the same drawing as images: assets/images/tab-bible*.png (scripts/render-bible-tab-icon.mjs).

export const BIBLE_ICON = {
  /** Cover + spine + page block, drawn as one outline. */
  outline: "M4.5 18.5V5A2.5 2.5 0 0 1 7 2.5h12.5v14H7A2.5 2.5 0 0 0 4.5 19 2.5 2.5 0 0 0 7 21.5h12.5v-5",
  cross: "M12.2 6v7.4M9.7 8.7h5",
  /** Solid cover with the cross as a hole (even-odd). */
  coverFill: "M7 2.5h12.5v14H7A2.5 2.5 0 0 0 4.5 19V5A2.5 2.5 0 0 1 7 2.5zM11.3 5.6v2.2H9.2v1.8h2.1v4.2h1.8V9.6h2.1V7.8h-2.1V5.6z",
  pages: "M4.5 19A2.5 2.5 0 0 0 7 21.5h12.5v-5",
  ribbon: "M14.6 16.5v6.6l1.45-1.3 1.45 1.3v-6.6z",
};

export function BibleIcon({ size = 22, color, filled = false }: { size?: number; color: ColorValue; filled?: boolean }) {
  const stroke = { stroke: color, strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {filled ? (
        <>
          <Path d={BIBLE_ICON.coverFill} fill={color} fillRule="evenodd" />
          <Path d={BIBLE_ICON.pages} {...stroke} />
        </>
      ) : (
        <>
          <Path d={BIBLE_ICON.outline} {...stroke} />
          <Path d={BIBLE_ICON.cross} {...stroke} />
        </>
      )}
      <Path d={BIBLE_ICON.ribbon} fill={color} />
    </Svg>
  );
}
