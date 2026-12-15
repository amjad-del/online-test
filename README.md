# Craft Tech – Online Quiz Test

A lightweight, mobile-first online MCQ examination application built for **Craft Tech's AI Powered Website Development Workshop**.

## Features
- **Craft Tech Green & Gold Branding:** Uses the official Craft Tech logo (`assets/craft-tech-logo.jpg`) with dark emerald green headings, crisp off-white cards, and gold highlights.
- **Simple Student Registration:** Collects only Student Full Name and Email Address, with validation and duplicate-attempt prevention.
- **50-Question Examination:** Exact 50 workshop MCQs, 4 options each, 1 mark per correct answer (50 total marks), no negative marking.
- **30-Second Per-Question Timer:** Auto-advances on expiry, blocks backward navigation, and preserves remaining timer & question state across page refreshes.
- **Organizer Console (`organizer.html`):**
  - Automatic ranking by highest score, then shortest completion time.
  - Confirmed #1 Winner spotlight, with explicit **Tie-Breaker Needed** detection if both score and completion time are tied.
  - Built-in **QR Code Generator** linked to your deployed examination URL (with localhost detection warning and PNG download).
  - **CSV Export** of all completed submissions.
  - **Cross-Device Collection (No Permanent Database):**
    1. **Temporary Live Sheet Sync:** Paste a free Google Apps Script Web App URL (using `google-apps-script/Code.gs`) into `organizer.html` or `js/config.js`. The QR code automatically embeds the collector link for students.
    2. **Offline / Backup Import:** Every student receives a tamper-evident `CTQ1:...` Result Code and downloadable `.json` file that can be pasted or uploaded in bulk into `organizer.html`.

## Deploying as a Static Site (Render / Netlify / GitHub Pages)
1. Upload the project folder to a Git repository (or deploy directly as a Static Site on Render with **Publish Directory: `.`** and no build command needed).
2. Open `https://<your-deployed-url>/organizer.html`.
3. (Optional, recommended for ~70 phones) Follow the **2-Min Sheet Setup Guide** on `organizer.html` using `google-apps-script/Code.gs`, paste the Web App URL, and click **Save & Sync**.
4. Share the generated QR code or copyable examination link with students.
