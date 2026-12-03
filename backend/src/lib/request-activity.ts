import type {RequestHandler} from 'express';

export function afterSuccessfulUserApiRequest(onActivity:()=>void):RequestHandler {
 return (req,res,next)=>{
  const path=req.path.replace(/\/+$/,'');
  if(req.method!=='OPTIONS'&&path.startsWith('/api/')&&!['/api/health','/api/ready'].includes(path)){
   res.once('finish',()=>{if(res.statusCode<400)onActivity()});
  }
  next();
 };
}
