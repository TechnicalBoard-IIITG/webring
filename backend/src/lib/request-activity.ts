import type {RequestHandler} from 'express';

const refreshRoutes=new Set(['/api/repositories','/api/repositories/showcase']);

export function afterSuccessfulRepositoryRequest(onActivity:()=>void):RequestHandler {
 return (req,res,next)=>{
  const path=req.path.replace(/\/+$/,'');
  if(req.method==='GET'&&refreshRoutes.has(path)){
   res.once('finish',()=>{if(res.statusCode<400)onActivity()});
  }
  next();
 };
}
