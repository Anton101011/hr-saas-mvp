import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'tests.js'));require('reflect-metadata');
const {AppModule}=require(path.join(build,'app.module.js'));
const Health=Reflect.getMetadata('controllers',AppModule)[0];
test('readiness confirms database connectivity while liveness stays independent',async()=>{
 let calls=0;const controller=new Health({$queryRaw:async()=>{calls++;return [{ready:1}];}});
 assert.equal(typeof controller.getReadiness,'function');
 assert.equal((await controller.getReadiness()).status,'ready');assert.equal(calls,1);
 assert.equal(controller.getHealth().status,'ok');
});
test('database unavailable readiness returns 503 without leaking database error',async()=>{
 const controller=new Health({$queryRaw:async()=>{throw Error('private connection detail');}});
 assert.equal(typeof controller.getReadiness,'function');
 await assert.rejects(controller.getReadiness(),e=>e.getStatus()===503&&!JSON.stringify(e.getResponse()).includes('private'));
});
