// Gửi email cổng doanh nghiệp. Có SMTP_URL thì gửi thật qua nodemailer; không có thì chỉ ghi log (dev) —
// KHÔNG bao giờ ghi token vào log khi NODE_ENV=production.

import nodemailer from 'nodemailer';
import { config } from '../config.ts';

export type MailKind = 'verify_email' | 'reset_password' | 'account_exists' | 'claim_decided';

export interface Mail { to: string; kind: MailKind; lang: string; link?: string; detail?: string }

export interface Mailer { send(m: Mail): Promise<void> }

const T: Record<'vi' | 'en', Record<MailKind, { subject: string; body: (m: Mail) => string }>> = {
  vi: {
    verify_email: { subject: 'Xác minh email tài khoản doanh nghiệp', body: (m) => `Chào bạn,\n\nBấm liên kết sau để xác minh email (hiệu lực 48 giờ):\n${m.link}\n\nNếu bạn không đăng ký, hãy bỏ qua email này.` },
    reset_password: { subject: 'Đặt lại mật khẩu', body: (m) => `Bấm liên kết sau để đặt mật khẩu mới (hiệu lực 1 giờ):\n${m.link}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.` },
    account_exists: { subject: 'Email này đã có tài khoản', body: (m) => `Có người vừa đăng ký bằng email này nhưng email đã có tài khoản. Nếu quên mật khẩu, hãy đặt lại tại:\n${m.link}` },
    claim_decided: { subject: 'Kết quả yêu cầu quản lý hồ sơ', body: (m) => `Yêu cầu quản lý hồ sơ của bạn đã được xử lý: ${m.detail}\n\nĐăng nhập: ${m.link}` },
  },
  en: {
    verify_email: { subject: 'Verify your business account email', body: (m) => `Hello,\n\nOpen this link to verify your email (valid for 48 hours):\n${m.link}\n\nIf you did not sign up, please ignore this email.` },
    reset_password: { subject: 'Reset your password', body: (m) => `Open this link to choose a new password (valid for 1 hour):\n${m.link}\n\nIf you did not request this, please ignore this email.` },
    account_exists: { subject: 'This email already has an account', body: (m) => `Someone tried to sign up with this email, which already has an account. If you forgot your password, reset it here:\n${m.link}` },
    claim_decided: { subject: 'Your profile management request', body: (m) => `Your request to manage a business profile has been reviewed: ${m.detail}\n\nSign in: ${m.link}` },
  },
};

export function renderMail(m: Mail): { subject: string; text: string } {
  const t = (m.lang === 'vi' ? T.vi : T.en)[m.kind];
  return { subject: `[Vietnam Map] ${t.subject}`, text: t.body(m) };
}

/** Bộ gửi lưu email trong bộ nhớ — dùng cho test. */
export class MemoryMailer implements Mailer {
  sent: Mail[] = [];
  async send(m: Mail) { this.sent.push(m); }
}

export function createMailer(): Mailer {
  if (config.smtpUrl) {
    const tx = nodemailer.createTransport(config.smtpUrl);
    return {
      async send(m) {
        const r = renderMail(m);
        await tx.sendMail({ from: config.mailFrom, to: m.to, subject: r.subject, text: r.text });
      },
    };
  }
  return {
    async send(m) {
      // Dev: không có SMTP. Không in liên kết chứa token ở production.
      const safe = config.production ? { ...m, link: m.link ? '(ẩn)' : undefined } : m;
      console.warn(`[mailer] Chưa cấu hình SMTP_URL — email KHÔNG được gửi:`, JSON.stringify({ ...safe, to: '(ẩn)' }));
    },
  };
}
