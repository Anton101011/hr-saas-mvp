import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'tests.js'));require('reflect-metadata');
const {plainToInstance}=require('class-transformer'),{validate}=require('class-validator');
const {JdDraftController}=require(path.join(build,'people/jd-draft.controller.js'));
test('JD retire accepts the required business reason while rejecting unrelated payload fields',async()=>{
 const Input=Reflect.getMetadata('design:paramtypes',JdDraftController.prototype,'retire')[2];
 assert.equal((await validate(plainToInstance(Input,{expectedVersion:3,reason:'岗位要求已更新'}),{whitelist:true,forbidNonWhitelisted:true})).length,0);
 assert.ok((await validate(plainToInstance(Input,{expectedVersion:3}),{whitelist:true,forbidNonWhitelisted:true})).length);
});
