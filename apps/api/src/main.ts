import 'dotenv/config';
import 'reflect-metadata';
import './tracing.js';
import { createApp } from './bootstrap.js';
import { AppConfig } from './config.js';

const config = AppConfig.load();
const app = await createApp(config);
await app.listen(config.env.PORT, '0.0.0.0');
