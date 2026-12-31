# Putting Lasai on Google Play (without rewriting the app)

Lasai is a web app. Instead of rebuilding it in Expo, we wrap the live website in an Android app (a "Trusted Web Activity"). The Play app always shows the latest version from Vercel.

## 1. Before you start
- Upload this version to GitHub and check that Vercel deploys it.
- Open https://parkinsontracker-sigma.vercel.app/app.html on your phone. Chrome should offer "Install app". If it does, the app is ready.
- Better: buy your own domain first (e.g. lasai.app or getlasai.com) and connect it in Vercel. The Play app is tied to the domain, so changing it later is painful.

## 2. Make the Android package
1. Go to https://www.pwabuilder.com and paste your app address (…/app.html).
2. Click **Package for stores → Android**.
3. Package ID: something like `app.lasai.twa`. Keep it forever.
4. Download the zip. It contains the `.aab` file for Play **and** a file called `assetlinks.json`.
5. **Keep the signing key file (.keystore) and its passwords somewhere safe.** You need them for every update. Don't put them on GitHub.

## 3. Connect the app to your website
- Open `assetlinks.json` from PWABuilder and copy its contents into `.well-known/assetlinks.json` in this project (replace the placeholder).
- Push to GitHub. Check that `https://YOUR-DOMAIN/.well-known/assetlinks.json` opens in the browser.
- Without this, the app shows a browser bar at the top.

## 4. Google Play Console
1. Create the developer account (one-off fee of 25 USD).
2. Create the app, upload the `.aab` to **Closed testing**.
3. **New personal accounts need 12 testers opted in for 14 days in a row** before they can apply for production. Start the closed test by mid-January to launch at the end of January.
4. Fill in: privacy policy link (privacy.html, with your contact email filled in), Data safety form (health data, stored in Firebase in the EU, users can delete it), health app declaration, content rating, screenshots.
5. In the description, say clearly that Lasai is not a medical device and does not give medical advice.

## 5. Updating
Changes on Vercel appear in the app automatically. You only upload a new `.aab` if you change the icon, name or package settings.

## Later: Expo
Move to Expo (React Native) when you need things a web app can't do well: reading data from a smartwatch through Health Connect, or reliable push reminders when the app is closed.
