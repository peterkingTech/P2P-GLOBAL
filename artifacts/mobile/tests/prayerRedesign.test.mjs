// Prayer tab redesign (owner brief 2026-12-12 "Complete Prayer Tab Redesign — Come. Pray. Stand Together.").
// Checks the page structure, Pray the Word collection, request privacy rules (client + migration 272/273),
// notifications and translations. Run: node tests/prayerRedesign.test.mjs
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(root, "..", "..");
const src = (f) => readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n");
const code = (f) => src(f).replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log(`FAIL ${n}`); } };

// ── Page structure ──────────────────────────────────────────────────────────────────────────────────────────
const home = code("components/more/PrayerHome.tsx");
const order = ["prayer.v2.momentTitle", "prayer.v2.requestsTitle", "prayer.v2.togetherTitle"].map((k) => home.indexOf(k));
ok("three sections in order: A Moment with God → Prayer Requests → Pray Together", order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2]);
ok("A Moment with God: today's Scripture + Begin Prayer + Pray the Word + My Prayers", home.includes("scriptureForDay()") && home.includes("prayer.v2.beginPrayer") && home.includes('"/prayer/pray-the-word"') && home.includes('"/prayer/journal"'));
ok("one clear Submit a Prayer Request action", (home.match(/prayer\.v2\.submitRequest/g) ?? []).length === 1 && home.includes('"/prayer/request/new"'));
ok("Pray Together: Global / My Peer Groups filters only", home.includes('["global", t("prayer.v2.filterGlobal")]') && home.includes('["peer", t("prayer.v2.filterPeers")]'));
ok("Testimony Wall kept (one quiet link) and Begin with Jesus kept", home.includes('"/prayer/testimony/feed"') && home.includes('"/prayer/sinners-prayer"'));
ok("no scheduling, invitations, library, Most engaged, streaks or stats on the page",
  !/pray-with-me|availability|invitation|gathering|prayer\/library|engaged|streak|leaderboard|Amen/i.test(home));
ok("no chat / call features inside Prayer", !/\/call\/|\/messages\/|startCall/.test(home + code("app/prayer/request/[id].tsx")));
ok("no AI anywhere in the Prayer screens", !/anthropic|openai|generateText|aiSummar|ai\//i.test(home + code("app/prayer/word/[id].tsx") + code("app/prayer/request/[id].tsx") + code("lib/prayerRequestsApi.ts")));

// ── I'm Praying ────────────────────────────────────────────────────────────────────────────────────────────
const card = code("components/prayer/RequestCard.tsx");
ok("I'm praying can be undone (toggle, not one-way)", home.includes("const on = !item.iAmPraying") && src("lib/prayerRequestsApi.ts").includes('.delete().eq("post_id", postId).eq("user_id", myId).eq("reaction_type", "praying")'));
ok("duplicate praying response is a no-op (unique row)", src("lib/prayerRequestsApi.ts").includes('error.code !== "23505"'));
ok("praying count only shown to the person who asked", card.includes("item.isMine ?") && card.includes("prayer.v2.peoplePraying") && !/prayingCount/.test(card.replace(/item\.isMine \?[\s\S]*?\) : onTogglePraying/, "")));
ok("card is not a button inside a button (web + screen readers)", !/<TouchableOpacity[^>]*s\.card/.test(card));

// ── Requests: form + privacy ───────────────────────────────────────────────────────────────────────────────
const form = code("app/prayer/request/new.tsx");
ok("form: optional title, request, visibility, anonymous for Global only, notification choices", form.includes("prayer.v2.titleOptional") && form.includes("prayer.v2.requestLabel")
  && ['key: "private"', 'key: "selected"', 'key: "global"'].every((k) => form.includes(k)) && form.includes('vis === "global" ? (') && form.includes("prayer.v2.notifyPraying") && form.includes("prayer.v2.notifyComments"));
ok("form: Private is the default", form.includes('useState<Vis>("private")'));
ok("form: who-can-see sentence shown before sending", form.includes("visibilitySummary(") && form.includes("s.summary"));
ok("form: Selected needs at least one person or group", form.includes('(vis !== "selected" || chosenEntries.length > 0)'));
const detail = code("app/prayer/request/[id].tsx");
ok("owner: edit, stop sharing, delete, update/testimony (never 'answered')", ["prayer.v2.edit\"", "prayer.v2.stopSharing\"", "prayer.v2.delete\"", "setRequestProgress"].every((k) => detail.includes(k)) && !/markAnswered|"answered"/.test(detail));
ok("others: report the request and each encouragement", detail.includes('report("prayer_post"') && detail.includes('report("prayer_comment"'));
ok("deleted / no-longer-shared request shows 'no longer available'", detail.includes("prayer.v2.notAvailable"));
ok("request reloaded every time it is shown (narrowed access applies at once)", detail.includes("useFocusEffect(useCallback(() => { void load(); }, [load]))") && home.includes("useFocusEffect"));

// ── Migration 272 / 273 ────────────────────────────────────────────────────────────────────────────────────
const m272 = readFileSync(path.join(repo, "migrations/272_prayer_requests_visibility.sql"), "utf8");
ok("272 is marked APPLIED with its backup (2026-12-12)", /^-- APPLIED to production 2026-12-12/.test(m272) && /backup P2P-Backups\/before-272-274-275-276-/.test(m272));
ok("272 is additive (no drop table / delete / truncate of user data)", !/drop table|truncate|delete from p2p_prayer_wall_posts|delete from p2p_prayer_wall_comments|delete from p2p_prayer_wall_reactions/i.test(m272));
ok("272: private + selected visibility, audience table, one visibility rule", m272.includes("'global', 'peer_group', 'selected', 'private'") && m272.includes("create table if not exists public.p2p_prayer_wall_audience") && m272.includes("function public.p2p_can_see_prayer_post"));
ok("272: private never visible to moderators; selected only once reported", /p\.visibility <> 'private'/.test(m272) && m272.includes("f.content_type = 'prayer_post' and f.content_id = p.id"));
ok("272: every read policy uses the rule (posts, comments, reactions)", (m272.match(/using \(p2p_can_see_prayer_post\(/g) ?? []).length >= 3);
ok("272: comments and praying only on requests the person can see", (m272.match(/with check \(user_id = \(select auth\.uid\(\)\) and p2p_can_see_prayer_post/g) ?? []).length === 2);
ok("272: anonymous author never returned to others", m272.includes("case when p.is_anonymous and p.user_id is distinct from me.uid then null else p.user_id end"));
ok("272: sharing only with connected people / own groups (checked on the server)", m272.includes("You can only share with people you are connected to.") && m272.includes("You can only share with groups you belong to."));
ok("272: praying notification respects choice and is sent once per person", m272.includes("if v_post.notify_praying then") && m272.includes("n.data ->> 'actorId' = new.user_id::text"));
ok("272: comment notification without comment text, no duplicates while unread", m272.includes("'Someone wrote on your prayer request.'") && m272.includes("n.read = false"));
ok("272: nothing granted to anon; new table revoked from default grants", m272.includes("revoke all on public.p2p_prayer_wall_audience from anon, authenticated, public") && !/grant [^;]* to anon/i.test(m272));
const m273 = readFileSync(path.join(repo, "migrations/273_prayer_anonymous_author_hidden.sql"), "utf8");
ok("273 proposed separately, after the new build, hides the author column only", /PROPOSED — not applied/.test(m273) && m273.includes("revoke select on public.p2p_prayer_wall_posts from anon, authenticated") && !/\buser_id\b,/.test(m273.match(/grant select \(([^)]*)\)/)?.[1] ?? "user_id,"));
ok("admin list no longer reads the author column (ready for 273)", !src("app/admin/content.tsx").includes('select("id,user_id,post_type'));
ok("client works before 272 (falls back to the existing tables)", src("lib/prayerRequestsApi.ts").includes("legacyList(") && src("lib/prayerRequestsApi.ts").includes("PGRST202"));

// ── Notifications routing ──────────────────────────────────────────────────────────────────────────────────
ok("encouragement notification opens the request (push + in-app)", src("lib/push.ts").includes('notificationType === "prayer_request_comment"') && src("app/notifications/index.tsx").includes('n.notificationType === "prayer_request_comment"'));

// ── Pray the Word ──────────────────────────────────────────────────────────────────────────────────────────
const col = src("lib/prayTheWordCollection.ts");
const cats = [...col.matchAll(/^\s+cat\("([a-z-]+)", "([^"]+)"/gm)].map((m) => m[2]);
ok("15 categories, in the brief's order", JSON.stringify(cats) === JSON.stringify(["Knowing God", "Intimacy With God", "Thanksgiving and Worship", "Wisdom and Direction", "Spiritual Growth and Transformation", "Strength and Perseverance", "Freedom and Victory Over Sin", "Love and Relationships", "Family and Home", "Church and Christian Community", "Evangelism and the Nations", "Peace and Rest", "Faith and Trust", "Intercession", "The Holy Spirit"]));
const refs = [...col.matchAll(/^\s+\["([^"]+\d+:\d+(?:-\d+)?)", "/gm)].map((m) => m[1]);
ok("105 Scripture entries, every one a valid single-chapter reference", refs.length === 105 && refs.every((r) => /^[1-3]? ?[A-Za-z ]+ \d+:\d+(-\d+)?$/.test(r)));
const brief = ["Exodus 34:6-7", "Psalm 145:8-9", "Jeremiah 9:23-24", "John 17:3", "Ephesians 1:17-19", "Hebrews 1:1-3", "Psalm 27:4", "Psalm 42:1-2", "Psalm 63:1-4", "Jeremiah 29:13", "John 15:4-7", "James 4:8", "Philippians 3:8-10",
  "Psalm 34:1-3", "Psalm 95:1-7", "Psalm 100:1-5", "Psalm 103:1-5", "Ephesians 5:18-20", "Colossians 3:16-17", "1 Thessalonians 5:16-18", "Proverbs 2:1-6", "Proverbs 3:5-6", "Psalm 25:4-5", "Psalm 32:8", "Psalm 119:105", "James 1:5", "Colossians 1:9-10",
  "Romans 12:1-2", "2 Corinthians 3:18", "Galatians 5:22-25", "Ephesians 3:16-19", "Ephesians 4:13-15", "Colossians 1:9-12", "2 Peter 1:5-8", "Isaiah 40:28-31", "Joshua 1:9", "Psalm 46:1-3", "Romans 5:3-5", "2 Corinthians 12:9-10", "Philippians 4:6-7", "Hebrews 12:1-3",
  "Psalm 51:10-12", "Romans 6:11-14", "Romans 8:1-6", "1 Corinthians 10:13", "Galatians 5:16", "Titus 2:11-14", "1 John 1:9", "John 13:34-35", "John 17:20-23", "Romans 12:9-18", "1 Corinthians 13:4-7", "Ephesians 4:1-3", "Colossians 3:12-14", "1 Peter 4:8-10",
  "Joshua 24:15", "Psalm 127:1-5", "Psalm 128:1-6", "Proverbs 22:6", "Ephesians 5:21-33", "Ephesians 6:1-4", "Colossians 3:18-21", "Matthew 9:37-38", "Acts 2:42-47", "Romans 12:4-8", "Ephesians 4:11-16", "Philippians 1:3-6", "Colossians 4:2-4", "2 Timothy 2:1-2",
  "Habakkuk 2:14", "Matthew 28:18-20", "Mark 16:15", "Luke 10:2", "Acts 1:8", "Romans 10:13-15", "Revelation 7:9-10", "Psalm 23:1-6", "Psalm 4:8", "Matthew 11:28-30", "John 14:27", "Philippians 4:6-9", "1 Peter 5:7",
  "Mark 9:23-24", "Romans 10:17", "2 Corinthians 5:7", "Hebrews 11:1-6", "Hebrews 10:23", "Genesis 18:22-33", "Exodus 32:11-14", "1 Samuel 12:23", "Ezekiel 22:30", "1 Timothy 2:1-4", "Ephesians 6:18-20", "James 5:13-16",
  "John 14:16-17", "John 14:26", "John 16:13-14", "Romans 8:14-16", "Romans 8:26-27", "Ephesians 5:18", "Jude 1:20-21"];
const missing = brief.filter((r) => !refs.includes(r));
ok("every Scripture the owner listed is in the collection", missing.length === 0 || console.log("  missing:", missing));
ok("no Bible text stored in the collection (fetched live from the licensed service)", !/\b(KJV|NIV|ESV|BSB|thee|thou|thy|ye)\b|verseText/.test(col.replace(/^\/\/.*$/gm, "")) && code("app/prayer/word/[id].tsx").includes("getScriptureText("));
const entries = [...col.matchAll(/^\s+\["[^"]+", "([^"]+)",\n\s+"([^"]+)",\n\s+\[([^\]]+)\],\n\s+"([^"]+)"\]/gm)];
ok("each entry has theme, context, 1–2 reflection questions and a prayer direction", entries.length === 105 && entries.every((m) => m[2].length > 30 && m[4].length > 15 && (m[3].match(/\?"/g) ?? []).length >= 1 && (m[3].match(/", "/g) ?? []).length <= 1));
const word = code("app/prayer/word/[id].tsx");
ok("Scripture page: passage, context, reflect, prayer direction (labelled as P2P guidance), Begin Praying, Read in Bible", ["prayer.v2.context", "prayer.v2.reflect", "prayer.v2.prayerDirection", "prayer.v2.directionNote", "prayer.v2.beginPraying", "<ReadInBibleLink"].every((k) => word.includes(k)));
ok("private reflection, optionally saved to My Prayers (journal)", word.includes("createJournalEntry(") && word.includes("prayer.v2.privateNote"));
const ptw = code("app/prayer/pray-the-word/index.tsx");
ok("discovery: featured, search, recently explored, categories (not all 15 at once), other ways in, all topics kept", ["prayer.v2.featured", "searchWord(", "RECENT_WORD_KEY", "PRAY_THE_WORD.slice(0, 6)", '"/prayer/discover"', '"/prayer/paths"', '"/prayer/pray-the-word/topics"'].every((k) => ptw.includes(k)));
ok("the 129-topic library still reachable", existsSync(path.join(root, "app/prayer/pray-the-word/topics.tsx")) && src("app/prayer/pray-the-word/topics.tsx").includes("getTopics()"));

// ── Theme + layout ─────────────────────────────────────────────────────────────────────────────────────────
const newFiles = ["components/more/PrayerHome.tsx", "components/prayer/RequestCard.tsx", "app/prayer/word/[id].tsx", "app/prayer/word/category/[key].tsx", "app/prayer/request/new.tsx", "app/prayer/request/[id].tsx", "app/prayer/pray-the-word/index.tsx"];
ok("no hard-coded white/black colours in the new Prayer screens", newFiles.every((f) => !/#fff\b|#ffffff|#000\b|#000000|"white"|"black"/i.test(code(f))));
ok("reading width limited on wide screens", ["app/prayer/word/[id].tsx", "app/prayer/request/[id].tsx", "app/prayer/pray-the-word/index.tsx"].every((f) => code(f).includes("PRAYER_READING_WIDTH")));
const layout = src("app/_layout.tsx");
ok("new screens draw their own header (no double back arrow)", ["prayer/word/[id]", "prayer/word/category/[key]", "prayer/request/new", "prayer/request/[id]", "prayer/pray-the-word/topics"].every((r) => layout.includes(`"${r}"`)));

// ── Translations ───────────────────────────────────────────────────────────────────────────────────────────
const en = JSON.parse(readFileSync(path.join(root, "locales/en.json"), "utf8")).prayer.v2;
const used = new Set(); for (const f of [...newFiles, "lib/prayerRequestsApi.ts"]) for (const m of src(f).matchAll(/prayer\.v2\.([A-Za-z0-9]+)/g)) used.add(m[1]);
ok("every label is a translation key with English text", [...used].every((k) => en[k] || en[`${k}_one`]));
ok("no hard-coded English labels in the new screens' JSX", newFiles.every((f) => !/>\s*[A-Z][a-z]+(?: [a-z]+){1,}\s*</.test(code(f))));

console.log(`prayerRedesign: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
