import * as ImagePicker from "expo-image-picker";
import { supabase } from "@/contexts/AuthContext";
import { resolveMediaUpload } from "@/lib/mediaUpload";

// Profile pictures for groups, communities and mission profiles (owner 2026-12-12: "let groups, missions have profile
// picture"). One picker (square crop) and two destinations:
//   • groups / communities → the public 'avatars' bucket, in the uploader's own folder (same rule as personal photos);
//     the server only accepts pictures stored there.
//   • mission profiles → the private 'mission-media' bucket, in the uploader's own folder; shown through short-lived
//     signed links like all mission media.

export async function pickSquareImage(): Promise<ImagePicker.ImagePickerAsset | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error("P2P needs access to your photos to choose a picture.");
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
  return r.canceled || !r.assets?.[0] ? null : r.assets[0];
}

/** Wide picture (cover images, e.g. Mission Spotlights) — 16:9 crop. */
export async function pickWideImage(): Promise<ImagePicker.ImagePickerAsset | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error("P2P needs access to your photos to choose a picture.");
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [16, 9], quality: 0.8 });
  return r.canceled || !r.assets?.[0] ? null : r.assets[0];
}

/** Mission Spotlight cover → storage path in the private mission-media bucket (uploader's own folder, as logos). */
export async function uploadMissionCover(userId: string, profileId: string, asset: ImagePicker.ImagePickerAsset): Promise<string> {
  const { ext, contentType } = resolveMediaUpload(asset);
  const path = `${userId}/profiles/${profileId}-cover-${Date.now()}.${ext}`;
  await upload("mission-media", path, asset, contentType);
  return path;
}

async function upload(bucket: "avatars" | "mission-media", path: string, asset: ImagePicker.ImagePickerAsset, contentType: string) {
  const buf = await (await fetch(asset.uri)).arrayBuffer();
  if (buf.byteLength > 10 * 1024 * 1024) throw new Error("That picture is too large (10 MB at most).");
  const { error } = await supabase.storage.from(bucket).upload(path, buf, { contentType, upsert: true });
  if (error) throw new Error("The picture didn't upload. Please try again.");
}

/** Group or community picture → public URL in the avatars bucket. */
export async function uploadGroupPicture(userId: string, kind: "group" | "community", id: string, asset: ImagePicker.ImagePickerAsset): Promise<string> {
  const { ext, contentType } = resolveMediaUpload(asset);
  const path = `${userId}/${kind}s/${id}.${ext}`;
  await upload("avatars", path, asset, contentType);
  return `${supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl}?t=${Date.now()}`;
}

/** Mission profile picture → storage path in the private mission-media bucket (the API stores the path). */
export async function uploadMissionLogo(userId: string, profileId: string, asset: ImagePicker.ImagePickerAsset): Promise<string> {
  const { ext, contentType } = resolveMediaUpload(asset);
  const path = `${userId}/profiles/${profileId}-${Date.now()}.${ext}`;
  await upload("mission-media", path, asset, contentType);
  return path;
}
