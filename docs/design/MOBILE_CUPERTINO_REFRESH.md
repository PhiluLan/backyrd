# Mobile: Cupertino Refresh

Delivery class: PRODUCT_RELEASE (presentation changes on the installed Wohin route; no runtime contract change). Reference: design chat `01a22d26-c1bb-7e40-bba8-912d9ad216d8`, latest “Cupertino Final / Liquid Glass Navigation”, Light and Dark, 2026-12-01. The frozen “Cupertino First” reference remains unchanged. The user's current instructions override prototype copy, font and navigation suggestions.

## Preserved product behavior

Barlow Condensed and Libre Franklin remain the canonical families. Existing copy and Home section order remain: nearby/city discovery, events, new spots, last completed Decision when available. The five existing tab destinations and protected routes remain; the prototype's heart/profile destinations do not replace the current Moment composer or feed. No Decision request, model, ranking, knowledge, consent, safety, session or backend contracts change.

## Presentation

Light uses a grouped grey background and white content; Dark uses black and charcoal. Pink is reserved for emphasis and selected controls. Text and semantic state colors meet WCAG AA against the three main surface levels. Main actions use high-contrast neutral fills. The existing appearance JSON remains authoritative, including native Android resource generation and legacy theme adapters.

Home uses a compact location/header/search hierarchy and smaller, legible headings. Place and event cards separate artwork from titles and metadata. Unknown hours, original image attribution, moods, prices and navigation are preserved. Wohin uses the same palette and presents result identity/actions beneath artwork; request processing and feedback remain unchanged.

The floating tab bar has a 70-point glass surface, 54-point selected icon plate and preserved accessible destination labels. iOS Reduce Transparency uses an opaque surface; browser and Android do not call the iOS-only preference API. No new animation or native dependency is introduced. Existing safe-area and keyboard clearance use the updated shared tab metrics.

## Validation and release

Mobile typecheck, contracts (including semantic contrast), lint and Web/iOS exports are required. Browser validation uses the real Expo app with an isolated synthetic backend, never production writes: Light/Dark, Home, events, new spots, recent Decision, Wohin, profile/settings navigation and narrow viewport checks. This is a realistic mobile browser check, not a physical iPhone approval. Native glass and OS preference behavior remain unverified on a physical iPhone; publication verification is distinct from on-device acceptance.

The implementation was followed by the Founder-authorized iOS OTA publication on 2026-12-01. The [release receipt](../operations/releases/MOBILE_CUPERTINO_OTA_2026_12_01.json) binds the canonical Main, certified Production artifact and verified served Hermes hash; synthetic validation exports were not used for publication. Android native resource colors require a matching native build; an OTA alone cannot replace already compiled Android color resources.
