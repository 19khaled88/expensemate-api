import mongoose from 'mongoose'

const OAuthTicketSchema = new mongoose.Schema({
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

export default mongoose.models.OAuthTicket || 
    mongoose.model('OAuthTicket',OAuthTicketSchema)