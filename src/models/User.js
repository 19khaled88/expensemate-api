import mongoose from 'mongoose'

const UserSchema = new mongoose.Schema(
    {
        displayName:{
            type:String,
            trim:true,
            maxlength: 100 
        },
        email: {
            type:String,
            lowercase:true,
            trim:true,
            sparse:true,
            unique:true 
        },

        emailValidation: {
            type:Boolean,
            default:false 
        },
        passwordHash:{
            type:String,
            select:false
        },

        avatarUrl:{
            type:String,
            default:null 

        },
        googleId:{
            type:String,
            unique:true,
            sparse:true
        },

        facebookId:{
            type:String,
            unique:true,
            sparse:true
        },
        githubId:{
            type:String,
            unique:true,
            sparse:true
        },

        isActive:{
            type:Boolean,
            default:true,
        }
    },
    {
        timestamps:true 
    }
);

export default mongoose.models.User ||
 mongoose.model("User", UserSchema);