import express from 'express';
import { config } from 'dotenv';
import mongoose from 'mongoose';
import {cors} from 'cors';
import {helmet} from 'helmet';
import {rateLimit} from 'express-rate-limit'

const authRoutes = require('./src/routes/auth');

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({limit:'20kb'}));

app.use('/auth', rateLimit({
        windowMs:15 * 60 * 1000,
        limit: 100,
        standardHeaders:'draft-8',
        legacyHeaders:false 
    }),
    authRoutes
);

app.get('/health',(req,res)=>{
    res.json({
        status:'ok',
        service:'ExpenseMate API'
    });
});

const requiredVariables = [
    'MONGODB_URI',
    'JWT_SECRET',
    'API_PUBLIC_URL',
    'MOBILE_REDIRECT_URI'
];

for(const key of requiredVariables){
    if(!process.env[key]){
        throw new Error(`Missing environment variable: ${key}`);
    }
}

async function startServer(){
    try {
        await mongoose.connect(process.env.MONGODB_URI);

        console.log('MongoDB connected successfully');

        const port = process.env.PORT || 4010;

        app.listen(port, "0.0.0.0", ()=>{
            console.log(`ExpenseMate API running on port ${port}`);
        })
    } catch (error) {
        console.log('Server startup failed:', error);
        process.exit(1);
    }
}

startServer();