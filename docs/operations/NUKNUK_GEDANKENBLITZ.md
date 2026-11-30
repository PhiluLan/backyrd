# NukNuk Gedankenblitz

Class: PRODUCT_RELEASE with Mobile and Supply Chain gates. Production mobile publication is a separate, manual release from an exact certified Main revision.

## Product and ownership

The visible character represents NukNuk during a real pending Wohin request. The active surface is `mobile/app/(tabs)/wohin.tsx`, through `WohinWaitCard` and the existing `NuknukAvatar`. The retired Decision route remains a redirect. Global character placement remains disabled; the inline search presence opts in explicitly.

The sole animation source is `mobile/assets/characters/nuknuk/rive-source/scene.rml`. Its exported `runtime/nuknuk.riv` is shared by native and web platform bindings. There is no second JavaScript character animation. Static artwork is used while the animation loads or if playback fails, without affecting the search.

## Runtime contract

- Artboard: `Nuknuk`.
- State machine: `Nuknuk Controller`.
- Established number input `Motion`: 0 quiet, 1 thinking (default), 2 complete, 3 uncertain.
- Accessibility view model: `NuknukAccessibility`, boolean `reduceMotion`, default true. It selects the static pose with open eyes immediately. The current native SDK does not expose legacy input setters, so the host uses the bound accessibility property and the authored Thinking default.
- The host pauses playback outside the foreground, when the tab loses focus, or while a covering sheet is open. SDK hooks dispose native resources; the web binding cleans up its canvas runtime on unmount.

The arrival lasts 350 ms. The 4.8-second thought/breath cycle keeps the feet anchored, uses a connected skinned image, restrained head/hair movement and small gaze shifts. A separate blink track uses unequal intervals. Reduced motion has no breathing, gaze shifts, hair movement, blink or symbol loop. The progress wrapper exposes one screen-reader label, not frame-by-frame announcements.

## Honest request lifecycle

The current Wohin transport exposes pending and final results, not a streamed checking/deciding/writing sequence. Do not synthesize those stages with timers. Thought accents are decorative and do not assert that a venue has been selected. The existing elapsed-time copy at 12/24 seconds remains truthful. Fast results immediately unmount the loader; no result waits for a loop or celebration. Empty/error UI and cancellation remain owned by the existing request flow.

## Native compatibility and delivery

The SDK introduces native modules. App/runtime 1.1.2 therefore requires a new iOS binary in TestFlight before compatible OTA updates. Old-runtime overrides fail closed; never publish this JavaScript to 1.1.0 or 1.1.1. The last observed EAS iOS build before this change was build 62, version/runtime 1.1.1, without the new SDK.

Rive CLI 1.9.2 local verification and inspection pass. Build the export with the Rive CLI while authenticated in the existing workspace. Its current free plan inserts a Rive splash screen. On 2026-11-30 the owner explicitly approved this splash for the first TestFlight proposal and declined a subscription. Do not remove the watermark or upgrade a subscription automatically. The first proposal intentionally retains the Rive splash.

## Acceptance and remaining release work

Local Rive captures cover breathing/thought phases, irregular blinks, the loop boundary and ten seconds of a static reduced-motion pose. TypeScript, mobile contracts, lint, the real iOS/Hermes export and the real Expo browser journey are the affected checks. The browser journey uses synthetic intercepted transport, including long loading, a static canvas under Reduce Motion, immediate result handoff and cancellation with a late response.

Native compilation, on-device frame rate, physical iPhone visual acceptance and TestFlight delivery are distinct checks. A successful JavaScript export or browser journey does not establish them. The focused viewport reproducer additionally verifies readable dark-mode text, a visible edit action above the composer at 320 × 568 and 390 × 844, and the full character bounds after resizing. The physical iPhone has not been validated for this change while the Mac is locked. No model, adapter, prompt, retrieval, ranking, consent, backend, database or authorization change belongs to this release.

## Web appearance reliability

The shared web color-scheme hook uses React’s external-store subscription, matching the native hook’s snapshot semantics. The prior React Native Web hook could miss a media event while its effect unsubscribed and resubscribed during renders, leaving a real old color on screen. Theme, tab chrome and Wohin consume the existing shared hook; native keeps its existing React Native export. The original strict appearance assertion is retained and exercised with a four-times-throttled browser. The focused reproducer failed on the old hook and passes thirty alternating changes after this fix.

## Native release evidence

The native SDK requires a store-signed binary. The source-bound EAS Production CI artifact is downloaded, hash-verified and submitted unchanged through Apple’s official upload tool; submission does not rebuild it. Its embedded Hermes bundle and the manual `IOS_OTA` export are different artifact types, with separate hashes in the release receipt. The manual Main certificate does not turn the OTA export into an IPA. No OTA to an older runtime is part of this publication.

See `releases/NUKNUK_GEDANKENBLITZ_2026_11_30.json` for the Main certificate, native CI build identity, signature/identifier/embedded-asset verification, Apple processing observation and physical-device limitation. The earlier build 63 is an unsubmitted candidate; build 64 contains the web appearance correction. The queued Expo submission was confirmed canceled before the direct Apple upload.
