// Firebase web config comes from build-time env vars, never from source:
//  - CI: GitHub Actions secrets (see .github/workflows/deploy.yml)
//  - local: a gitignored .env.local file with VITE_FIREBASE_* lines
// Blank values keep shared notes off. The API key still ends up in the built JavaScript
// (any web app must), so it is restricted in Google Cloud to this site and to Firestore.
export const FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? '',
}
