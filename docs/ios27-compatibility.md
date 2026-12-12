# iOS 27 SDK / Xcode 27 — compatibility report (2026-12-12)

Sources: docs.expo.dev/build-reference/infrastructure (updated 9 Nov 2026), docs.expo.dev/versions/latest, developer.apple.com/news/upcoming-requirements. No build was run; nothing was changed.

## Current toolchain
- Expo SDK **57.0.25**, React Native **0.86.3**, managed workflow (no checked-in `ios/`), EAS Build in the cloud.
- `eas.json` sets **no `image`** → EAS uses `auto`, which for SDK 57 picks the `sdk-57` image = **macOS Tahoe 26.5 + Xcode 26.6** (iOS 26 SDK).
- No `expo-build-properties` plugin → default deployment target for SDK 57 = **iOS 16.4**.
- Native pieces: local modules `call-system`, `call-foreground-service`, `p2p-widgets` (WidgetKit, Swift), Notification Service + Content extensions (config plugins), `react-native-agora`, expo-video/audio (background audio), expo-camera, expo-image-picker, expo-location, expo-notifications.

## What EAS offers now
- Xcode 27 images: `macos-tahoe-26.6-xcode-27.0`, `…-27.1` (aliases `latest`, `sdk-58`), `…-27.2`.
- EAS note: apps built with Xcode 27 **only launch on iOS 27 if they use the UIKit scene life cycle**; on SDK 57 set `ios.enableSceneSupport` in `expo-build-properties`.
- Expo SDK 58 (React Native 0.88) is current; its default image is Xcode 27.1. Minimum iOS for SDK 56–58: 16.4.

## Apple requirement
Uploads must be built with **Xcode 26 / iOS 26 SDK** (since 28 Apr 2026). **No Xcode 27 requirement is announced.** iOS 27 SDK is optional today.

## Options
1. **Stay on SDK 57 + Xcode 26.6 (today)** — compliant, no risk.
2. **SDK 57 + Xcode 27 image**: add `expo-build-properties` with `ios.enableSceneSupport: true`, set `"image": "macos-tahoe-26.6-xcode-27.1"` on the iOS profiles. Risks: scene life cycle changes how the app starts, opens deep links, handles CallKit/VoIP pushes and widget/notification extensions — every one must be retested on a device.
3. **Upgrade to Expo SDK 58** (RN 0.88, Xcode 27 by default) — recommended route to iOS 27, done as its own release: `npx expo install expo@^58 --fix`, review breaking changes, rebuild the three local native modules, check `react-native-agora` and other native libs for SDK 58 / RN 0.88 support, keep deployment target 16.4 (no member forced onto iOS 27).

**Recommendation**: option 3 in a dedicated branch after the current features are released; test calls (CallKit/VoIP), push + both notification extensions, widgets, background audio, camera/photo permissions, deep links and sign-in on iOS 26 and 27 devices. Needs owner approval before any upgrade or build.
