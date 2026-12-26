-- 288: make voice-message storage private (step 2 of 2).
-- Apply ONLY after 287 is live AND the app build that plays signed links
-- (lib/voiceUrl.ts) is installed by members: older app versions play the
-- public link and would show "Voice message unavailable" after this.
-- Nothing is deleted; reverse by setting public = true and re-creating
-- voice_messages_public_read from 070.

UPDATE storage.buckets SET public = false WHERE id = 'voice-messages';
DROP POLICY IF EXISTS "voice_messages_public_read" ON storage.objects;
