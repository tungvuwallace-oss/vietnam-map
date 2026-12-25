import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 3002);
createApp({ db: process.env.DB_PATH ?? 'reviews.db', adminToken: process.env.ADMIN_TOKEN, origin: process.env.WEB_ORIGIN, trustProxy: process.env.TRUST_PROXY === '1' })
  .listen(port, () => console.log(`Máy chủ đánh giá: http://localhost:${port}`));
