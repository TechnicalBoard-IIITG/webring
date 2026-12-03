import {describe,it,expect,vi} from 'vitest';
import express from 'express';
import request from 'supertest';
import { afterSuccessfulUserApiRequest } from '../src/lib/request-activity.js';

describe('user API activity',()=>{
 it('ignores health/readiness probes and preflight, and triggers after successful user requests',async()=>{
  const activity=vi.fn();
  const app=express();
  app.use(afterSuccessfulUserApiRequest(activity));
  app.get('/api/health',(_req,res)=>res.json({status:'ok'}));
  app.get('/api/ready',(_req,res)=>res.json({status:'ready'}));
  app.get('/api/members',(_req,res)=>res.json({members:[]}));
  app.get('/api/failure',(_req,res)=>res.status(500).end());

  await request(app).get('/api/health');
  await request(app).get('/api/ready');
  await request(app).options('/api/members');
  expect(activity).not.toHaveBeenCalled();
  await request(app).get('/api/members');
  expect(activity).toHaveBeenCalledTimes(1);
  await request(app).get('/api/failure');
  expect(activity).toHaveBeenCalledTimes(1);
 });
});
