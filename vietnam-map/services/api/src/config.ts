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
};

export function assertAdminToken(): void {
  if (config.adminToken.length < 12) {
    throw new Error('ADMIN_TOKEN phải có ít nhất 12 ký tự (đặt trong .env)');
  }
}
