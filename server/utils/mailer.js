const nodemailer = require('nodemailer');
const { IS_PROD } = require('./security');

// Uses SMTP_* settings if present, otherwise Gmail (GMAIL_USER + GMAIL_APP_PASSWORD).
function transport() {
  if (process.env.SMTP_HOST) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    return nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    });
  }
  return null;
}

const FROM = () => process.env.MAIL_FROM || `TruckFlow <${process.env.SMTP_USER || process.env.GMAIL_USER || 'no-reply@localhost'}>`;

// True when the server can actually send email
const mailConfigured = () => !!(process.env.SMTP_HOST || (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD));

async function sendMail({ to, cc, subject, text, html, replyTo, attachments, fromName }) {
  const t = transport();
  if (!t) {
    if (!IS_PROD) console.log(`\n[mail not configured] To: ${to}\nSubject: ${subject}\n${text}\n${(attachments || []).map(a => `[attachment] ${a.filename}`).join('\n')}\n`);
    else console.warn('Email is not configured (set SMTP_* or GMAIL_* in .env); message not sent.');
    return;
  }
  // From: shows the carrier's name, sent through the app's own address; replies go to the carrier
  const from = fromName ? `"${String(fromName).replace(/["\r\n]/g, '')} via TruckFlow" <${(FROM().match(/<([^>]+)>/) || [])[1] || FROM()}>` : FROM();
  await t.sendMail({ from, to, cc, subject, text, html, replyTo, attachments });
}

function appUrl() {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

module.exports = { sendMail, appUrl, mailConfigured };
