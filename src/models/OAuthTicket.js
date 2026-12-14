import mongoose, { mongo } from 'mongoose'

const schema = new mongoose.Schema({
    ticketHash:{
        type:String,
        required:true,
        unique:true 
    },
    userId:{
        type: mongoose.Schema.Types.ObjectId,
        required:true,
        ref:"User"
    },
    expiresAt:{
        type:Date,
        required:true,
        expires:0
    }
});

module.exports = mongoose.model('OAuthTicket',schema)