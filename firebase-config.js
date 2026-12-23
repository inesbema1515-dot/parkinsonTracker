// OnTime – Firebase connection
// Values from: Firebase console → Project settings → General → Your apps → Web app → Config
export const firebaseConfig = {
  apiKey: "// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyAEMSLvhskFbnlkphgbGeDrb29Zr5hssVU",
  authDomain: "parkinson-8c7f5.firebaseapp.com",
  projectId: "parkinson-8c7f5",
  storageBucket: "parkinson-8c7f5.firebasestorage.app",
  messagingSenderId: "171564203629",
  appId: "1:171564203629:web:d726152f937173e06a4964",
  measurementId: "G-GRKE4MX7LB"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};
