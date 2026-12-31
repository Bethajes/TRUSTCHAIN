import 'dotenv/config';
import 'reflect-metadata';
import './tracing.js';
import { createApp } from './bootstrap.js';
import { AppConfig } from './config.js';

const config = AppConfig.load();
const app = await createApp(config);
// Proxies reuse idle connections. Closing them first (Node's default is 5 s) would surface as random 500s.
app.getHttpServer().keepAliveTimeout = 75_000;
app.getHttpServer().headersTimeout = 80_000;
await app.listen(config.env.PORT, '0.0.0.0');
