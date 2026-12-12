import React from "react";
import ShareStorySheet from "@/components/kingdom-stories/ShareStorySheet";
import { APP_SCHEME } from "@/lib/sharing";
import { missionShareMessage } from "@/lib/missionsSocialApi";
import type { FeedItem } from "./MissionCard";

// Share a Missions post or story — inside P2P (to one of your chats, normal message rules apply) or outside with the
// phone's share sheet. Only the caption/title and a link are shared; private / project / followers-only posts are not
// offered for sharing outside P2P (the share button stays in-app only for them).
export function postShareMessage(p: { id: string; caption: string | null; account?: { name: string } | null }) {
  const by = p.account?.name ? `${p.account.name}: ` : "";
  return `🌍 P2P Missions — ${by}${(p.caption ?? "").slice(0, 200)}\n${APP_SCHEME}://missions/post/${p.id}`;
}

export default function MissionShareSheet({ item, onClose }: { item: FeedItem | null; onClose: () => void }) {
  if (!item) return null;
  if (item.type === "story") {
    return <ShareStorySheet visible onClose={onClose} story={{ id: item.story.id, title: item.story.title }}
      message={missionShareMessage(item.story)} heading="Share this mission story" note="Only the story's title, summary and link are shared." />;
  }
  const p = item.post;
  const publicPost = p.visibility === "public" && p.status === "published";
  return <ShareStorySheet visible onClose={onClose} story={{ id: p.id, title: p.caption ?? "Mission post" }} allowOutside={publicPost}
    message={postShareMessage(p)} heading="Share this post"
    note={publicPost ? "Only the caption and a link are shared." : "This post isn't public, so it can only be shared inside P2P — people still need permission to open it."} />;
}
