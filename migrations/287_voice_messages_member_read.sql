-- 287: voice messages readable by the people in that chat (step 1 of 2).
-- Additive only: adds a read rule so the app can make short-lived signed
-- links for chat members. The storage stays public until 288 is applied,
-- so phones on older app versions keep playing voice messages meanwhile.
-- File path layout (since 070): <sender id>/<conversation id>/<time>.<ext>

DROP POLICY IF EXISTS "voice_messages_member_read" ON storage.objects;
CREATE POLICY "voice_messages_member_read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'voice-messages'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR (
        (storage.foldername(name))[2] ~ '^[0-9a-fA-F-]{36}$'
        AND public.p2p_is_conversation_member(((storage.foldername(name))[2])::uuid, auth.uid())
      )
    )
  );
