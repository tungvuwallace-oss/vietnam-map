// Cấu hình đọc từ biến môi trường (.env ở thư mục gốc, xem .env.example).

export const config = {
  port: Number(process.env.API_PORT ?? 3001),
  host: process.env.API_HOST ?? '0.0.0.0',
  databaseUrl:
    process.env.DATABASE_URL ??
    `postgres://${process.env.PGUSER ?? 'vnmap'}:${process.env.PGPASSWORD ?? 'vnmap_dev'}@${process.env.PGHOST ?? 'localhost'}:${process.env.PGPORT ?? 5432}/${process.env.PGDATABASE ?? 'vnmap'}`,
  valhallaUrl: process.env.VALHALLA_URL ?? 'http://localhost:8002',
  /** Để trống thì tìm kiếm chạy thẳng trên PostgreSQL (pg_trgm). */
  opensearchUrl: process.env.OPENSEARCH_URL ?? '',
  adminToken: process.env.ADMIN_TOKEN ?? '',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  /** Địa chỉ web công khai, dùng để dựng liên kết trong email (xác minh, đặt lại mật khẩu). */
  publicWebUrl: (process.env.PUBLIC_WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
  /** SMTP để gửi email cổng doanh nghiệp, vd smtps://user:pass@smtp.example.com:465. Trống → chỉ ghi log (dev). */
  smtpUrl: process.env.SMTP_URL ?? '',
  mailFrom: process.env.MAIL_FROM ?? 'Vietnam Map <no-reply@localhost>',
  production: process.env.NODE_ENV === 'production',
  /** CHỈ dev/test: trả token xác minh/đặt lại trong phản hồi API khi chưa có SMTP. Luôn tắt khi NODE_ENV=production. */
  bizDevEchoTokens: process.env.NODE_ENV !== 'production' && process.env.BIZ_DEV_ECHO_TOKENS === '1',
};

export function assertAdminToken(): void {
  if (config.adminToken.length < 12) {
    throw new Error('ADMIN_TOKEN phải có ít nhất 12 ký tự (đặt trong .env)');
  }
}
