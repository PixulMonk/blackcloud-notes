import nodemailer from 'nodemailer';

// Create a test account or replace with real credentials.
export const transporter = nodemailer.createTransport({
  host: 'localhost',
  port: 1025, //send via 1025 and open localhost:1080 for MailDev
  secure: false, // true for 465, false for other ports
  // MailDev runs locally without a trusted certificate. This applies to this
  // connection only, never to the rest of the process.
  tls: { rejectUnauthorized: false },
});
