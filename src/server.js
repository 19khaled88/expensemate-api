
import 'dotenv/config';

import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import authRoutes from "./routes/auth.js";


const app = express();

app.set('trust proxy', 1)

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: "20kb" }));

// Validate required configuration
const requiredVariables = [
  "MONGODB_URI",
  "JWT_SECRET",
  "API_PUBLIC_URL",
  "MOBILE_REDIRECT_URI"
];

for (const key of requiredVariables) {
  if (!process.env[key]) {
    throw new Error(`Missing environment variable: ${key}`);
  }
}


console.log("OAuth configuration:", {
  googleClientId: Boolean(process.env.GOOGLE_CLIENT_ID),
  googleClientSecret: Boolean(process.env.GOOGLE_CLIENT_SECRET),
  apiPublicUrl: Boolean(process.env.API_PUBLIC_URL),
  mobileRedirectUri: Boolean(process.env.MOBILE_REDIRECT_URI),
});

// Reuse MongoDB connection across requests
let connectionPromise;

async function connectDB(){
  if(mongoose.connection.readyState === 1){
    return;
  }

  if(!connectionPromise){
    connectionPromise = mongoose.connect(
      process.env.MONGODB_URI
    ).catch(error =>{
      connectionPromise = null 
      throw error;
    });
    // console.log("MongoDB connected successfully");
  }

  await connectionPromise;

}

// Ensure database is ready before handling requests
app.use(async (req, res, next)=>{
  try {
    await connectDB();
    next()
  } catch (error) {
    console.error('MongoDB connection failed:', error)

    res.status(503).json({
      success:false,
      message:'Database temporarily unavailable'
    })
  }
});

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "ExpenseMate Root API"
  });
});

app.get('/health',(req,res)=>{
  res.json({
    status:'ok',
    database:mongoose.connection.readyState === 1
      ? 'Connected'
      : 'Disconnected'
  });
});

app.use(
  "/auth",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: "draft-8",
    legacyHeaders: false
  }),
  authRoutes
);

// Export Express app for vercel
export default app;

// start local server only outside vercel
if(!process.env.VERCEL){
  const PORT = process.env.PORT || 4000;

  let server;
  let isShuttingDown = false

  async function startServer(){
    try {
      await connectDB();
      console.log('MongoDB connected successfully');
      
      server = app.listen(PORT, "0.0.0.0", () => {
        console.log(`ExpenseMate API running on port ${PORT}`);
      });

      server.on('error',error=>{
        console.error('HTTP server error:', error);
        process.exitCode = 1;
      });
      
    } catch (error) {
        console.error('Server startup failed:', error);
        process.exitCode = 1;
    }
  }

  async function gracefullyShutdown(signal){
    if(isShuttingDown) return;
    isShuttingDown = true;

    console.log(
        `\n${signal} received. Starting graceful shutdown...`
    );

    // Safety timeout: force termination if shutdown hangs
    const shutdownTimeout = setTimeout(()=>{
      console.error('Shutdown timed out. Forcing exit.');

      process.exit(1);
    }, 10000);

    shutdownTimeout.unref();

    try {
      if(server){
        // stop accepting new connections
        await new Promise((resolve, reject)=>{
          server.close(error =>{
            if(error){
              reject(error);j
            }else{
              resolve();
            }
          });

          // close idle keep-alive connections
          server.closeIdleConnections?.();
        });
      }

      console.log('HTTP server closed successfully');

      // Disconnect MongoDB
      await mongoose.disconnect();

      console.log('MongoDB disconnected successfully');
      console.log('ExpenseMate server stopped successfully');

      clearTimeout(shutdownTimeout);

    } catch (error) {
      console.error('Graceful shutdown failed:', error);

      clearTimeout(shutdownTimeout);
      process.exitCode = 1;
    }
  }

  // Handle Ctrl+C
  process.on('SIGINT',()=>{
    gracefullyShutdown('SIGINT');
  });

  // Handle termination signal
  process.on('SIGTERM',()=>{
    gracefullyShutdown('SIGTERM');
  });

  startServer();
}


