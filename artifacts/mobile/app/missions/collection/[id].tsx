import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, ActivityIndicator, useWindowDimensions, TouchableOpacity } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { MHeader, useMissionStyles } from "@/components/missions/ui";
import MissionCard, { feedItemKey, type FeedItem } from "@/components/missions/MissionCard";
import CommentsSheet from "@/components/missions/CommentsSheet";
import MissionShareSheet from "@/components/missions/MissionShareSheet";
import { getCollection, removeFromCollection, type SocialKind } from "@/lib/missionsNetApi";

// A Mission Collection: posts organised around one outreach, campaign or ongoing mission. The account's owner and
// administrators can remove posts (add them from a post's page).
export default function MissionCollectionScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, s } = useMissionStyles();
  const { width } = useWindowDimensions();
  const cardW = Math.min(width, 720) - 32;
  const [d, setD] = useState<any>(null);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [comments, setComments] = useState<{ kind: SocialKind; id: string } | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await getCollection(String(id));
      setD(r); setItems(r.posts.map((p: any) => ({ type: "post", post: p, likeCount: p.likeCount, iLike: p.iLike, commentCount: p.commentCount, saved: p.saved })));
    } catch (e: any) { setError(e?.message || "This collection isn't available."); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <View style={s.screen}>
      <MHeader title={d?.collection?.title ?? "Collection"} />
      <ScrollView contentContainerStyle={s.content}>
        {error ? <Text style={s.text}>{error}</Text> : !d ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /> : (
          <>
            <Text style={s.title}>{d.collection.title}</Text>
            {d.collection.description ? <Text style={[s.text, { marginTop: 6 }]}>{d.collection.description}</Text> : null}
            <View style={{ gap: 16, marginTop: 16 }}>
              {items.length ? items.map((i) => (
                <View key={feedItemKey(i)}>
                  <MissionCard item={i} width={cardW} onComments={(k, x) => setComments({ kind: k, id: x })} onShare={setSharing}
                    onPlay={(it) => router.push(`/missions/reels?start=${feedItemKey(it)}` as any)} onChange={(n) => setItems((l) => l.map((x) => (feedItemKey(x) === feedItemKey(n) ? n : x)))} />
                  {d.canManage && i.type === "post" ? (
                    <TouchableOpacity onPress={async () => { await removeFromCollection(d.collection.id, i.post.id).catch(() => {}); await load(); }} style={{ paddingVertical: 8 }} accessibilityRole="button">
                      <Text style={s.muted}>Remove from this collection</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )) : <Text style={s.muted}>No posts in this collection yet.</Text>}
            </View>
          </>
        )}
      </ScrollView>
      <CommentsSheet target={comments} onClose={() => setComments(null)} />
      <MissionShareSheet item={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}
