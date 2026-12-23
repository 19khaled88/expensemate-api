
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

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "ExpenseMate Root API"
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

async function startServer() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    console.log("MongoDB connected successfully");

    const port = process.env.PORT || 4000;

    app.listen(port, "0.0.0.0", () => {
      console.log(`ExpenseMate API running on port ${port}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
}

startServer();
