/**
 * Craft Tech Online Examination Configuration
 *
 * Optional Live Result Collection (No Permanent Database):
 * Deploy the included google-apps-script/Code.gs as a Web App and paste its
 * URL into COLLECTOR_WEBHOOK_URL below before deploying, OR paste it directly
 * on organizer.html to embed it into the student QR code automatically.
 */
window.CRAFT_TECH_CONFIG = {
  APP_TITLE: "Craft Tech – Online Quiz Test",
  WORKSHOP_NAME: "AI Powered Website Development Workshop",
  TIME_PER_QUESTION_SEC: 30,
  TOTAL_QUESTIONS: 50,
  MARKS_PER_QUESTION: 1,
  // Optional: Paste your Google Apps Script Web App URL here before deploying
  // Example: "https://script.google.com/macros/s/AKfycb.../exec"
  COLLECTOR_WEBHOOK_URL: ""
};
