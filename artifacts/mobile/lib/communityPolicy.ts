// P2P Global Default Community Policy — version 1 (owner brief 2026-12-12, platform-wide part 1).
// Applies to every group, family circle, community, church group and peer group from the moment it is created.
// Group owners and admins cannot switch it off. The version is recorded on the server (migration 276, proposed).
// Changing the wording = a new version: add it here and to p2p_community_policy_versions; members re-acknowledge.

export const COMMUNITY_POLICY_VERSION = 1;

export const COMMUNITY_POLICY = {
  title: "P2P Global Community Policy",
  intro: "P2P groups are for genuine fellowship, learning, discipleship and collaboration. This policy is on in every group and cannot be switched off.",
  rules: [
    "No abuse or abusive behaviour.",
    "No harassment, bullying or intimidation.",
    "No insults, personal attacks, humiliation or degrading language.",
    "No threats, violence or encouragement of violence.",
    "No hate speech, discrimination or targeted persecution.",
    "No scams, fraud, impersonation or deception.",
    "No money laundering or suspicious financial activity.",
    "No fundraising, donation requests or requests for money or transfers.",
    "No advertising, commercial promotion or unsolicited marketing.",
    "No buying and selling, marketplace activity or product listings.",
    "No spam, repeated unsolicited messages or irrelevant promotion.",
    "No phishing, malicious links or attempts to get personal information.",
    "No sharing other people’s private information, photos or conversations without permission.",
    "No sexual exploitation, grooming or inappropriate conduct.",
    "No illegal activity or content that breaks the law.",
    "No use of a group for anything unrelated to its genuine community purpose.",
  ],
  money: "Groups must never be used to ask for money — not personal fundraising, investments, cryptocurrency or unapproved ministry appeals. If P2P ever offers approved fundraising, it will be a separate, controlled feature.",
  ads: "Genuine mission updates and organisational news are welcome. Advertising, sponsored posts, affiliate links, business offers and buy-and-sell posts are not — including when they are presented as community participation.",
  enforcement: "Report anything that breaks this policy from the message, the member’s profile or the group. Group admins can remove posts, restrict posting, pause someone’s participation or remove them, and serious matters — threats, scams, exploitation or anything illegal — go to the P2P team. No one is removed just because someone reported them: reports are reviewed, and decisions can be appealed.",
} as const;
