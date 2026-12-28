# Lasai – Parkinson's medication, meals and check-ins

Lasai is a web app for people with Parkinson's. It helps them:
- follow the medication plan their care team set (dose times and a "protein window" around each dose),
- log meals with a photo and a protein level (Low / Medium / High),
- record how they feel (ON, OFF, tremor, freezing, extra movements) with one tap,
- see the last 7 days of meals, doses and symptoms, and print it for their neurologist.

Lasai only reminds people of their own plan. It never decides or changes doses.

Built with plain HTML, CSS and JavaScript + Firebase (Authentication and Firestore). No build step.

## Files
| File | What it is |
| --- | --- |
| `index.html` | Marketing homepage (animations: `home.css`, `home.js`) |
| `app.html` | The app itself (all screens) |
| `app.js` | App logic |
| `firebase.js` | Connects to Firebase |
| `firebase-config.js` | **Your Firebase keys go here** |
| `firestore.rules` | Security rules: each user can only see their own data |
| `style.css` | Design |
| `privacy.html` | Draft privacy notice (fill in your contact email) |
| `manifest.json`, `icon.svg` | Lets people add Lasai to their home screen |

## Setup (about 15 minutes)

### 1. Create the Firebase project
1. Go to https://console.firebase.google.com → **Create a project** → name it `ontime`. You can turn Google Analytics off.
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable → Save.**
3. **Build → Firestore Database → Create database.**
   - Location: **europe-west1 (Belgium)** or **eur3 (Europe)**. Health data should stay in the EU, and this can't be changed later.
   - Start in **production mode**.
4. In Firestore, open the **Rules** tab, delete what's there, paste everything from `firestore.rules`, and click **Publish**.
5. **Project settings (gear icon) → General → Your apps → Web (`</>`)** → app nickname `Lasai web` → **Register app** (no Firebase Hosting needed).
6. Copy the values from `firebaseConfig` into `firebase-config.js` in this folder.

### 2. Put it on GitHub and Vercel
1. Create a new GitHub repo (e.g. `ontime`) and upload all the files in this folder (so `index.html` is at the top level).
2. In Vercel: **Add New → Project → Import** the repo → Framework preset **Other** → **Deploy**.
3. Copy your Vercel address (e.g. `ontime.vercel.app`).
4. Back in Firebase: **Authentication → Settings → Authorized domains → Add domain** → paste your Vercel address. Without this, sign-in won't work on Vercel.

### 3. Try it
Open your Vercel link on your phone, create an account, set up a medication plan, and log a meal and a check-in. On iPhone use **Share → Add to Home Screen**; on Android, **⋮ → Add to Home screen**.

## Version 3 features
- **Pattern insights** (`insights.js`): personal patterns from the last 28 days, shown on Today, History and the clinician report.
- **Meal ideas** (`recipes.js`): 21 starter recipes tagged lighter / more protein, suggested from the next dose time, with diet filters and links to trusted sources. To be reviewed by a dietitian.
- **Say or type it** (`voice.js`): "I took my pill", "I feel stiff", "I walked 20 minutes", "I had pasta". Always asks to confirm before saving. Speaking works in Chrome, Edge and Safari; typing works everywhere.
- **Clinician report**: one-page summary for 7, 14 or 28 days, printable as PDF.
- **Plan QR**: show a medication plan as a QR code and scan it on another phone (uses qrcode-generator and jsQR from cdn.jsdelivr.net).

## Data stored
```
users/{uid}                 name, med, doses ["08:00", ...], before, after, consentAt
users/{uid}/events/{id}     type: "dose" | "meal" | "feel", at (time), + doseTime / level, name / feel, note
```
Meal photos are **not** uploaded. They stay on the phone, and only the meal name and protein level are saved.

## Known limits of version 1
- Reminders only appear while the app is open. Real push notifications need a service worker + Firebase Cloud Messaging (next step).
- One user type (patient). Caregiver and clinician sharing come next.
- Protein level is chosen by the user. AI meal recognition can be added later via a server function.

## Before real patients use it
- Fill in the contact email in `privacy.html` and have the privacy notice and GDPR setup reviewed (health data is a special category under GDPR).
- Use test accounts with made-up data while you're developing.
