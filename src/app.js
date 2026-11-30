import express from "express";
import cors from "cors";
import fs from 'fs';
import path from "path";
// import productsRoutes from './routes/products.routes.js';
// import usersRoutes from './routes/users.routes.js';

import { fileURLToPath } from 'url';

import router from './routes/index.js';

// Las variables de entorno ya están cargadas por index.js
const app = express();

// 🔧 Trust proxy for nginx reverse proxy (safe setting for express-rate-limit)
const trustProxySetting = process.env.NODE_ENV === 'production' ? 1 : false;
app.set('trust proxy', trustProxySetting);

// CORS configurado para producción
const corsOptions = {
  origin: process.env.NODE_ENV === 'production' 
    ? [
        process.env.URL_FRONTEND,   // http://tienda.lujandev.com
        process.env.URL_ADMIN,      // https://admin.lujandev.com
        'https://app.lujandev.com', // App SaaS
      ].filter(Boolean)
    : [
        'http://localhost:4200',    // Tienda (dev)
        'http://localhost:5000',    // Tienda (dev alternativo)
        'http://localhost:5001',    // Ecommerce (dev)
        'http://localhost:4201',    // Admin (dev)
        'http://localhost:4202',    // App SaaS (dev)
        'http://localhost:3000',    // Otros servicios
      ], // Orígenes específicos en desarrollo
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'token', 'x-guest-data', 'X-Guest-Session', 'X-Tenant-Id', 'x-tenant-id']
};

app.use(cors(corsOptions));

// 🚨 Sentry tracing middleware (debe ir ANTES de las rutas)
import { sentryTracingMiddleware } from './config/sentry.js';
app.use(sentryTracingMiddleware());

// -------------------- __dirname para ES Modules --------------------
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// -------------------- Middleware para Stripe Webhook --------------------
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), (req, res, next) => {
  console.log('[App] Stripe webhook request hit', req.method, req.originalUrl);
  console.log('[App] Raw body isBuffer:', Buffer.isBuffer(req.body), 'length:', req.body.length);
  next();
});

// -------------------- Middleware para Printful Webhook --------------------
app.post('/api/printful-webhook/webhook', express.json({
  limit: '50mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

// -------------------- Printful V2 signed webhook --------------------
app.post('/api/printful-webhook/v2/webhook', express.json({
  limit: '1mb',
  inflate: false,
  verify: (req, res, buf) => {
    req.rawBody = Buffer.from(buf);
  }
}));

// -------------------- Middleware global para JSON/urlencoded --------------------
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// -------------------- Middleware de cache --------------------
app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    next();
});

// -------------------- Timeout --------------------
app.use((req, res, next) => {
    req.setTimeout(5 * 60 * 1000); // 5 minutos (en milisegundos)
    next();
});

// -------------------- Ruta index --------------------
app.get('/', (req, res) => {
  const indexPath = path.join(__dirname, 'public', 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');

  html = html.replace(/{{URL_BACKEND}}/g, process.env.URL_BACKEND);

  res.send(html);
});

// -------------------- Enterprise Monitoring Endpoints --------------------
// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    database: 'connected',
    services: {
      stripe: !!process.env.STRIPE_SECRET_KEY,
      printful: !!process.env.PRINTFUL_API_TOKEN
    }
  });
});

// 🧪 Sentry test endpoint (solo en desarrollo)
app.get('/sentry-test', (req, res) => {
  if (process.env.NODE_ENV !== 'production') {
    import('./config/sentry.js').then(({ testSentryBackend }) => {
      testSentryBackend();
      res.json({ 
        message: 'Sentry backend test executed', 
        timestamp: new Date().toISOString(),
        check: 'See Sentry dashboard for results'
      });
    });
  } else {
    res.status(404).json({ error: 'Endpoint not available in production' });
  }
});

// Dashboard HTML
app.get('/dashboard.html', (req, res) => {
  const dashboardPath = path.join(__dirname, 'public', 'dashboard.html');
  
  if (fs.existsSync(dashboardPath)) {
    res.sendFile(dashboardPath);
  } else {
    res.status(404).json({ 
      error: 'Dashboard not found',
      message: 'El archivo dashboard.html no existe en public/',
      path: dashboardPath
    });
  }
});

// Métricas JSON para Dashboard
app.get('/metrics/latest.json', (req, res) => {
  const metricsPath = path.join(__dirname, '../metrics/latest.json');
  
  if (fs.existsSync(metricsPath)) {
    try {
      const data = fs.readFileSync(metricsPath, 'utf8');
      const jsonData = JSON.parse(data);
      res.json(jsonData);
    } catch (error) {
      res.status(500).json({ 
        error: 'Error reading metrics',
        message: error.message 
      });
    }
  } else {
    res.status(404).json({ 
      error: 'Metrics not found',
      message: 'Ejecuta: bash scripts/checkProductionHealth.sh',
      path: metricsPath
    });
  }
});

// -------------------- Archivos estáticos --------------------
// Servir uploads desde /api/public (para screenshots de módulos, etc)
app.use(express.static(path.join(__dirname, '..', 'public')));
// Servir assets desde /api/src/public (index.html, dashboard.html, etc)
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api/', router);

// -------------------- Email template --------------------
app.use('/assets', express.static(path.join(__dirname, 'src/assets')));
app.get('/email-resetpassword', (req, res) => {
  res.sendFile(path.join(__dirname, 'mails/email_resetpassword.html'));
});
app.get('/email-resetpassword-admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'mails/email_resetpassword_admin.html'));
});

// 🚨 Sentry error handler (debe ir AL FINAL, después de todas las rutas)
import { sentryErrorHandler } from './config/sentry.js';
app.use(sentryErrorHandler());

export default app
