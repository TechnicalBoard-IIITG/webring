import {describe,it,expect,vi} from 'vitest';
import express from 'express';
import request from 'supertest';
import { afterSuccessfulRepositoryRequest } from '../src/lib/request-activity.js';

describe('repository refresh activity',()=>{
 it('starts catch-up only after successful repository reads',async()=>{
  const activity=vi.fn();
  const app=express();
  app.use(afterSuccessfulRepositoryRequest(activity));
  app.get('/api/health',(_req,res)=>res.json({status:'ok'}));
  app.get('/api/ready',(_req,res)=>res.json({status:'ready'}));
  app.get('/api/members',(_req,res)=>res.json({members:[]}));
  app.get('/api/repositories',(req,res)=>req.query.fail?res.status(500).end():res.json({repositories:[]}));
  app.get('/api/repositories/showcase',(_req,res)=>res.json({items:[]}));

  await request(app).get('/api/health');
  await request(app).get('/api/ready');
  await request(app).options('/api/repositories');
  await request(app).get('/api/members');
  expect(activity).not.toHaveBeenCalled();
  await request(app).get('/api/repositories');
  expect(activity).toHaveBeenCalledTimes(1);
  await request(app).get('/api/repositories/showcase');
  expect(activity).toHaveBeenCalledTimes(2);
  await request(app).get('/api/repositories?fail=1');
  expect(activity).toHaveBeenCalledTimes(2);
 });
});
