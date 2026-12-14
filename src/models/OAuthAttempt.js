import mongoose, { mongo } from 'mongoose'


const schema = new mongoose.Schema({
    state:{
        type:String,
        required:true,
        unique:true 
    },
    provider:{
        type:String,
        required:true 
    },
    redirectUri:{
        type:String,
        required:true,
    },
    codeVerifier:String,
    expiresAt:{
        type:Date,
        required:true,
        expires:0
    }
});

module.exports = mongo.module('OAuthAttempt',schema)