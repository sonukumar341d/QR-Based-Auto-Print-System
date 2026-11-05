const app = express();

// ========================================
// FINAL CORS CONFIGURATION
// ========================================

const allowedOrigins = [
  'https://qr-based-auto-print-frontend.onrender.com',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  ...(cfg.frontendOrigins || [])
]
  .map(origin => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const corsOptions = {
  origin: function (origin, callback) {

    if (!origin) {
      return callback(null, true);
    }

    const normalizedOrigin = origin.replace(/\/+$/, '');

    if (allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }

    console.error('CORS BLOCKED:', origin);

    return callback(null, false);
  },

  methods: [
    'GET',
    'HEAD',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS'
  ],

  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Agent-Token'
  ],

  optionsSuccessStatus: 204,
  maxAge: 86400
};

// CORS FIRST
app.use(cors(corsOptions));

// Handle all preflight requests
app.options(/.*/, cors(corsOptions));

// Security
app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: 'cross-origin'
    }
  })
);

// JSON
app.use(express.json({ limit: '1mb' }));

// Rate Limiting
app.use(rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false
}));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: cfg.maxFileMb * 1024 * 1024,
    files: 1
  }
});