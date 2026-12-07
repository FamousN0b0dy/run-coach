# Run Coach for iPhone

The native iPhone version of Run Coach. It has everything the web app does, plus:

- **GPS that keeps tracking with the screen locked**, with voice cues that carry on over your music
- **Apple Health:** heart rate for your runs, and runs recorded on an Apple Watch imported automatically
- **Pause for illness, injury or holidays,** then a gentle rebuild based on how long you were off
- **Strength sessions** (at home or in the gym), fitted around your runs

It uses the same tested plan engine as the web app (`../plan.js`, copied in by `npm run sync-engine`).

You don't need a Mac for any of this. Everything below works from GitHub Codespaces, a free computer in your browser. You can use it in Safari on your iPhone, but a laptop is easier.

---

## 1. Try it now, free, in Expo Go

Expo Go is a free App Store app that runs apps in development. In Expo Go, GPS only tracks while the app is open, and Apple Health is off. Everything else works.

1. Install **Expo Go** from the App Store.
2. Go to github.com/FamousN0b0dy/run-coach, tap **Code → Codespaces → Create codespace on main**, and wait a minute or two while it sets up.
3. In the terminal at the bottom, run:
   ```
   cd mobile
   npx expo start --tunnel
   ```
   If it asks to install `@expo/ngrok`, say yes.
4. A QR code appears. Scan it with your iPhone camera and it opens in Expo Go.
5. When you're done, stop the codespace (**Codespaces → Stop**) so it doesn't use up your free hours.

## 2. Install the real app with TestFlight

This needs the **Apple Developer Program**: 99 USD a year, charged in local currency.

1. Join at developer.apple.com/programs. Approval can take a day or two.
2. Create a free account at **expo.dev**.
3. Open your codespace and run:
   ```
   cd mobile
   npx eas-cli@latest login
   npx eas-cli@latest build --platform ios --profile production --auto-submit
   ```
   - The first time, it asks you to log in to your Apple account and offers to create the certificates and app ID. Say yes to everything.
   - The build runs on Expo's Macs and takes about 15–30 minutes. Expo's free plan includes 15 iOS builds a month.
   - When it finishes, it uploads the app to App Store Connect.
4. Go to **appstoreconnect.apple.com → Apps → Run Coach → TestFlight**.
   - Add yourself as an internal tester.
   - Install the **TestFlight** app on your iPhone and accept the invite.
5. **Friends:** add them as external testers.
   - Apple does a quick beta review first (usually about a day).
   - Use `https://famousn0b0dy.github.io/run-coach/privacy.html` as the privacy policy URL.
   - Your friends get an email and install the app through TestFlight.
6. **Updating:** run the build command again.

When the app first asks for **Location**, choose **"Allow While Using App"**. When you start your first run, it asks again: choose **"Change to Always Allow"**. That's what lets GPS keep going with the screen locked. The app only tracks during a run.

## 3. Move your data from the web app

1. In the web app, go to **Progress → Settings → Export backup**.
2. Save the file to iCloud Drive.
3. In the iPhone app, go to **Progress → Settings → Restore backup** and pick that file.

## Development

```
npm install            # also copies the shared plan engine in
npm test               # engine tests, including 500 random runners against every training rule
npm run typecheck
npm run lint
```

| Folder | What's in it |
|---|---|
| `src/app/` | Screens (Expo Router) |
| `src/lib/model.ts` | Plan, progress, coach and check-in logic |
| `src/lib/tracker.ts` | GPS recording and voice cues |
| `src/lib/health.ts` | Apple Health |
| `src/lib/store.ts` | Saved data (on the phone only) |
