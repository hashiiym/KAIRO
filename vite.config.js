import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const loadedByVite = (globalThis.__KAIRO_VITE_ENV_KEYS__ ||= new Set())
  for (const key of [
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_TOKEN_ENCRYPTION_KEY',
    'CRON_SECRET',
    'APP_BASE_URL',
    'GROQ_API_KEY',
    'GEMINI_API_KEY',
    'YOUTUBE_API_KEY',
    'VITE_SUPABASE_URL',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'GROQ_ECHO_MODEL',
    'ECHO_MAX_BYTES',
    'ECHO_MAX_DURATION_SEC',
    'ECHO_MAX_REQUESTS_PER_MIN',
    'ECHO_ENABLED',
    'SARVAM_API_KEY',
    'SARVAM_CHAT_MODEL',
    'SARVAM_STT_MODEL',
    'SARVAM_ENABLED',
    'SARVAM_MOCK_MODE',
    'SARVAM_PHASE_BUDGET_CREDITS',
    'SARVAM_TOTAL_BUDGET_CREDITS',
    'SARVAM_PROTECTED_RESERVE_CREDITS',
    'SARVAM_USER_RPM_LIMIT',
    'SARVAM_USER_DAILY_CREDITS',
    'SARVAM_ENABLE_GUEST_MOCK',
    'SARVAM_PHASE2_BUDGET_CREDITS',
    'SARVAM_DOC_MAX_BYTES',
    'SARVAM_DOC_MAX_PAGES',
    'SARVAM_PHASE3_BUDGET_CREDITS',
    'SARVAM_PHASE4_BUDGET_CREDITS',
    'SARVAM_PHASE5_BUDGET_CREDITS',
    'SARVAM_QUIZ_SECRET',
    'SARVAM_STT_MAX_BYTES',
    'SARVAM_STT_MAX_DURATION_SEC',
  ]) {
    if (env[key] !== undefined && (!process.env[key] || loadedByVite.has(key))) {
      process.env[key] = env[key]
      loadedByVite.add(key)
    }
  }

  const API_ROUTES = {
    '/api/chat': '/api/chat.js',
    '/api/skill-coach': '/api/skill-coach.js',
    '/api/sarvam/stt': '/api/sarvam/stt.js',
    '/api/doc-ai/jobs': '/api/doc-ai/jobs.js',
    '/api/doc-ai/organize': '/api/doc-ai/organize.js',
    '/api/doc-ai/import': '/api/doc-ai/import.js',
    '/api/youtube': '/api/youtube.js',
    '/api/notes/analyze': '/api/notes/analyze.js',
    '/api/google-calendar': '/api/google-calendar.js',
    '/api/echo/devices': '/api/echo/devices.js',
    '/api/echo/transcribe': '/api/echo/transcribe.js',
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'vite-plugin-api-dev',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            const routePath = req.url ? req.url.split('?')[0] : '';
            const modPath = API_ROUTES[routePath];
            if (modPath) {
              try {
                const { default: handler } = await server.ssrLoadModule(modPath);
                const queryString = req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '';
                req.query = Object.fromEntries(new URLSearchParams(queryString).entries());

                const chunks = [];
                req.on('data', chunk => {
                  chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
                });
                req.on('end', async () => {
                  const rawBuffer = Buffer.concat(chunks);
                  req._rawBuffer = rawBuffer;
                  const ct = String(req.headers['content-type'] || '').toLowerCase();
                  if (!ct.includes('audio/') && !ct.includes('application/pdf') && !ct.includes('multipart/form-data') && !ct.includes('octet-stream')) {
                    const text = rawBuffer.toString('utf8');
                    try {
                      req.body = text ? JSON.parse(text) : {};
                    } catch {
                      req.body = text;
                    }
                  } else {
                    req.body = rawBuffer;
                  }
                  res.status = (code) => {
                    res.statusCode = code
                    return res
                  }
                  res.json = (data) => {
                    res.setHeader('Content-Type', 'application/json')
                    res.end(JSON.stringify(data))
                    return res
                  }
                  await handler(req, res)
                })
              } catch (err) {
                res.statusCode = 500
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ error: err.message }))
              }
            } else {
              next()
            }
          })
        }
      }
    ],
    build: {
      rolldownOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined
            if (id.includes('react-dom') || /[\\/]react[\\/]/.test(id) || id.includes('scheduler')) {
              return 'vendor-react'
            }
            if (id.includes('@supabase')) return 'vendor-supabase'
            if (id.includes('lucide-react')) return 'vendor-icons'
            if (id.includes('pdf-lib') || id.includes('pako') || id.includes('@pdf-lib')) return 'vendor-pdf'
            if (id.includes('date-fns')) return 'vendor-date'
            return undefined
          },
        },
      },
    },
  }
})


