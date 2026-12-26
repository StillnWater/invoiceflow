import { formatCurrency } from '../utils/money.js';
import nodemailer from 'nodemailer';

let transporter = null;

const getTransporter = () => {
  if (transporter) return transporter;

  const { EMAIL_USER, EMAIL_PASS } = process.env;
  if (!EMAIL_USER || !EMAIL_PASS) {
    return null; // Email not configured
  }

  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: EMAIL_USER, pass: EMAIL_PASS },
  });
  return transporter;
};

/**
 * Send an email. Never throws — logs and skips when email is not configured
 * or delivery fails, so the app keeps working without email.
 */
export const sendEmail = async ({ to, subject, text, html }) => {
  try {
    const tx = getTransporter();
    if (!tx) {
      console.log(`[email] Not configured. Would send to ${to}: ${subject}`);
      return { sent: false, reason: 'not_configured' };
    }

    await tx.sendMail({
      from: process.env.EMAIL_USER,
      to,
      subject,
      text,
      html,
    });
    return { sent: true };
  } catch (error) {
    // Never crash the request on email failure
    console.error('[email] Send failed:', error.message);
    return { sent: false, reason: 'send_failed' };
  }
};

export const sendInvoiceEmail = async (invoice, client, freelancer) => {
  return sendEmail({
    to: client.email,
    subject: `Invoice ${invoice.number} from ${freelancer.name}`,
    text: `Dear ${client.name},\n\nPlease find invoice ${invoice.number} for ${freelancer.name}. Due date: ${new Date(invoice.dueDate).toLocaleDateString('en-IN')}.\n\nThank you.`,
  });
};

export const sendPaymentReceiptEmail = async (payment, invoice, client, balance) => {
  const money = amount => formatCurrency(amount, invoice.currency);
  return sendEmail({
    to: client.email,
    subject: `Payment received for invoice ${invoice.number}`,
    text: [
      `Dear ${client.name},`,
      '',
      `Thank you for your payment of ${money(payment.amount)} for invoice ${invoice.number}.`,
      `Payment date: ${payment.paidOn.toISOString().slice(0, 10)}`,
      `Method: ${payment.method.replaceAll('_', ' ')}`,
      `Receipt ID: ${payment.id}`,
      balance === 0 ? 'This invoice is paid in full.' : `Remaining balance: ${money(balance)}`,
    ].join('\n'),
  });
};
