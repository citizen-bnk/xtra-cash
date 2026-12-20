# XTRA-CASH motion and icon system

## One identity, two treatments
- **Fire in colour:** The full wallet lockup reads XTRA-CASH. Use it for everyday branding, the Expo dashboard, static splash art, and the hero poster. A tagline is optional on a large lockup only. Static brand assets never show ice.
- **Grayscale for app stores:** Use the opaque graphite app icon with the same fire-wallet shape. Apple artwork is 1024 × 1024 RGB, Google Play artwork is 512 × 512 RGBA, and 216/512 grayscale sizes are provided for stores that request them. Check the live Huawei artwork field before submission.
- **Compact XTRA:** Tiny favicons and wallet glyphs say XTRA, never a standalone X. The white Android notification mark is a 96 × 96 transparent PNG. Use separate 48/24 sizes where a specific target needs them. No tagline, colour effect or movement in the status bar.

## Motion vocabulary
| UI phase | Visual | When to use it |
| --- | --- | --- |
| Burning | Continuous, silent fire loop | Idle artwork in an eligible view, or an indefinite wait such as loading content. It is not a warning. |
| Cooling | One partial ice sweep, then holds | An operation is actually in progress. If it keeps running, retain its plain-language status. |
| Frozen | One short steam release, then holds | The operation really completed. Use a different text/status for errors, offline, declined, pending or unknown outcomes. |
| Static fallback | Warm fire-wallet mark | Reduced motion, pause, unsupported playback, or when motion is out of view. Status text never changes meaning. |

The full campaign clip ends with “Put Out the Fire.” It does not loop while users are working. Do not use the campaign tagline for routine spinners, receipts, security warnings or notifications. Do not use the frost cue to infer a frozen card, cleared funds, completed disbursement or credit approval. Those require their own verified state and wording.

## Integration
- Mobile: shared `Loading` defaults to `burning`, or pass `phase="cooling"` for work actually in progress. `BrandMotion` accepts `burning`, `cooling`, or `frozen` with a caller-supplied label. Mobile UAT only via `EXPO_PUBLIC_UAT_FIRE_ICE_BRAND=1`; open More → XTRA motion preview (UAT). Native launcher uses the grayscale icon; Android uses the bundled white notification glyph. Production EAS profile is unchanged.
- Website: `@xtra/ui` shared `Loading` and the account route loading boundary use the same vocabulary when `NEXT_PUBLIC_UAT_FIRE_ICE_BRAND=1` is set at build time. Configure this in the dedicated UAT deployment only. `/brand-motion-preview` is a no-index local simulation, not a financial workflow. Leave it disabled on public deployments. Serve clips from `/brand/motion`.
- Burning includes a pause control; web pauses when hidden or out of view, and mobile removes playback on navigation blur or while backgrounded. No audio, no push sent, no network dependency for bundled native animation. Review presentation with Reduce Motion on on-device and verify native notification contrast.
- Keep media copies byte-identical in `apps/mobile/assets/uat-brand/motion` and `apps/web/public/brand/motion`. The collateral kit contains runnable render scripts, exact inputs, static assets, media and the integration patch. Do not promote to production until signed build and device checks are done.
