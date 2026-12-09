## 6. النشر على الويب وتثبيت التطبيق (PWA & Web Deployment)
- **التثبيت كتطبيق مستقل (Android / iOS / Windows / macOS):**
  - يدعم النظام معايير **Progressive Web App (PWA)** مع ملف `manifest.webmanifest` وخدمة **Service Worker** للتخزين المؤقت والعمل دون إنترنت.
  - اضغط زر **تثبيت التطبيق على الجهاز** من الشريط الجانبي أو شاشة الدخول (وفي أجهزة iOS عبر زر المشاركة -> إضافة إلى الشاشة الرئيسية).
- **النشر على الويب عبر Firebase Hosting:**
  1. نفّذ البناء النهائي: `npm run build` (ينتج مجلد `dist/` شاملاً ملفات PWA والـ Service Worker).
  2. انشر على الويب: `firebase deploy` (يستخدم إعدادات `firebase.json` المرفقة لنشر الواجهة مع قواعد وإحالات Firestore).
- **النشر على خادم Node.js / Cloud Run (مع بوابة LAN Gateway):**
  1. نفّذ: `npm run build`
  2. شغّل الإنتاج: `NODE_ENV=production npm start` على المنفذ `3000` (أو قيمة `PORT`).
