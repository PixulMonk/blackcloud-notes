import {
  FORGOT_PASSWORD_TEMPLATE,
  PASSWORD_RESET_SUCCESS_TEMPLATE,
  PASSWORD_CHANGE_SUCCESS_TEMPLATE,
  ACCOUNT_DELETION_CONFIRMATION_TEMPLATE,
  VERIFY_EMAIL_TEMPLATE,
  WELCOME_EMAIL_TEMPLATE,
  VAULT_WIPE_CONFIRMATION_TEMPLATE,
} from "./emailTemplates";

import { emailClient } from "./emailClient";
import { escapeHtml } from "../utils/escapeHtml";

const logoUrl = `${process.env.CLIENT_URL}/logo/logo-horiz.png`;

// A replacer function, so "$&" in a name isn't read as a replacement pattern.
const withName = (template: string, name: string) =>
  template.replace("{name}", () => escapeHtml(name));

export const sendEmailTemplate = async (
  to: string,
  subject: string,
  html: string,
  replyTo?: string,
) => {
  try {
    await emailClient.send({
      to,
      subject,
      html,
      ...(replyTo && { replyTo }),
    });
    console.log(`Email sent successfully: To: ${to} Subject: ${subject}`);
  } catch (error) {
    console.error("sendEmailTemplate failed:", error);
    throw error;
  }
};

// Spefic email functions

// No name here: this goes to an address nobody has verified yet, so user text
// (which mail apps may autolink) stays out of it.
export const sendVerificationEmail = async (
  email: string,
  verificationToken: string,
) => {
  const template = VERIFY_EMAIL_TEMPLATE
    .replace("{verificationToken}", verificationToken)
    .replace("{logoUrl}", logoUrl);
  await sendEmailTemplate(email, "Verify Your Email", template);
};

export const sendWelcomeEmail = async (name: string, email: string) => {
  const template = withName(WELCOME_EMAIL_TEMPLATE, name).replace(
    "{logoUrl}",
    logoUrl,
  );
  await sendEmailTemplate(email, "Welcome to BlackCloud", template);
};

// No name here either: a reset can be requested for an unverified account.
export const sendPasswordResetEmail = async (
  email: string,
  resetLink: string,
) => {
  const template = FORGOT_PASSWORD_TEMPLATE
    .replace("{resetLink}", resetLink)
    .replace("{logoUrl}", logoUrl);
  await sendEmailTemplate(email, "Password Reset", template);
};

export const sendPasswordResetSuccessEmail = async (
  name: string,
  email: string,
) => {
  const template = withName(PASSWORD_RESET_SUCCESS_TEMPLATE, name).replace("{logoUrl}", logoUrl);
  await sendEmailTemplate(email, "Your Password Has Been Reset", template);
};

export const sendPasswordChangeSuccessEmail = async (
  name: string,
  email: string,
) => {
  const template = withName(PASSWORD_CHANGE_SUCCESS_TEMPLATE, name).replace("{logoUrl}", logoUrl);
  await sendEmailTemplate(email, "Your Password Was Changed", template);
};

export const sendAccountDeletionConfirmationEmail = async (
  name: string,
  email: string,
) => {
  const template = withName(ACCOUNT_DELETION_CONFIRMATION_TEMPLATE, name).replace("{logoUrl}", logoUrl);
  await sendEmailTemplate(email, "Your Account Has Been Deleted", template);
};

export const sendSupportContactEmail = async (
  fromEmail: string,
  subject: string,
  message: string,
) => {
  const html = `
    <p><strong>From:</strong> ${escapeHtml(fromEmail)}</p>
    <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
    <hr />
    <p>${escapeHtml(message).replace(/\n/g, "<br />")}</p>
  `;
  await sendEmailTemplate(
    process.env.SUPPORT_INBOX!,
    `[Support] ${subject}`,
    html,
    fromEmail, // replyTo
  );
};

export const sendVaultWipeConfirmationEmail = async (
  name: string,
  email: string,
) => {
  const template = withName(VAULT_WIPE_CONFIRMATION_TEMPLATE, name).replace("{logoUrl}", logoUrl);
  await sendEmailTemplate(email, "Your Vault Was Wiped", template);
};
