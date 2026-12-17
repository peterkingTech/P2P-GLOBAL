// Crisis response is a future feature (owner, 2026-12-17): there is no staffed
// crisis team yet, so every member-facing entry point is hidden. The code,
// screens, database tables, admin pages and the help-request trigger all stay
// in place. To bring it back, set this to true and ship a new app build.
//
// Hidden while false:
//   - the red heart "I need help now" button on My Profile (components/HelpButton.tsx)
//   - "Crisis Response Department" in Contact P2P Global (app/messages/contact-p2p.tsx)
//   - the word "crisis" in the Contact P2P Global row on Messages
//   - "I'm struggling" on My Profile (it promises a counselor follow-up) — owner 2026-12-17
export const CRISIS_RESPONSE_ENABLED = false;
