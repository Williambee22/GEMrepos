# GEM — General Effect Media
Cross-platform Expo / React Native starter. This is source code, not a signed store build.

## Run on Windows
1. Install Node.js (LTS) and Expo Go on your phone.
2. Extract this folder and open it in VS Code.
3. Open a terminal in the folder containing package.json.
4. Run `npm install`, then `npx expo start`.
5. Scan the QR code in Expo Go (same network); if needed try `npx expo start --tunnel`.

The starter targets Expo SDK 58, matching the current Expo Go release as of November 30, 2026. Run `npm install`, then `npx expo start`. If Expo reports dependency mismatches, run `npx expo install --fix` and restart with `npx expo start --clear`.

## Store build
Create Apple Developer and Google Play Console accounts. Set your own unique bundle identifier and Android package in app.json. Add final icons, splash screen, privacy disclosures and original content. With an Expo account, use `npx eas-cli@latest login`, `npx eas-cli@latest build:configure`, then `npx eas-cli@latest build --platform all --profile production`. Store submission requires signing, store listings and review. Cloud iOS builds can be initiated on Windows.

## Content
`data.js` contains demonstration articles and a small illustrative directory. Verify historical facts before publishing. The app has no backend, authentication, persistent saved items, push notifications, or actual CMS yet. Saved items last for the running session. The hero uses a typographic placeholder instead of unlicensed photographs. No live news is fetched. For production, connect the interface to an editorial CMS/API and add persistent storage, rights-cleared media and editorial verification. This starter has not been executed on a device in the creation environment.
