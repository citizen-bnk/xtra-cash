# XTRA-CASH on foldables and tablets

The Expo mobile app chooses its layout from the current window. Compact and split-screen windows use a single column. Wide windows give Home and Loans room for two sections side by side. Android uses Jetpack WindowManager to avoid the separating hinge, and iPhone Duo uses UIKit division regions on iOS 27.1 or later. The flat inner screen uses the same width rules as other wide screens. A horizontal fold keeps the interactive app on the larger available side. On older OS versions or in Expo Go the app adapts to window size.

## Verification

- Run `pnpm --filter @xtra/shared build`, `pnpm --filter @xtra/mobile typecheck` and `node --test apps/mobile/test/window-layout.test.cjs` from the repository root.
- From `apps/mobile`, build with EAS profile `foldable-test`. It produces an Android APK and an unsigned iOS simulator build. The iOS profile uses Xcode 27.1 to compile the UIKit division-region support.
- On iPhone Duo in Xcode Device Hub, check the cover display, the flat inner display, book and tabletop positions, and split-screen resizing. Check a standard iPhone and iPad in portrait and landscape as well.
- In Android Studio, check a stock phone, a tablet, and a foldable emulator in closed, open, book and tabletop positions. If available, repeat on a physical Galaxy Z Fold and Pixel Fold or equivalent.
- Rotate and fold while entering text in a loan form and while composing an Assistant message. Verify that drafts and the selected tab survive, that controls avoid the hinge, and that Pay, loan details and menu destinations remain reachable with large system text.
