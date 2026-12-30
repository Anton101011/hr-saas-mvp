import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'leave-attachment-tests.js'));require('reflect-metadata');
const {AttendanceService,leaveDocument}=require(path.join(build,'attendance/attendance.service.js'));
const {BadRequestException,ForbiddenException,NotFoundException}=require('@nestjs/common');

const jpeg=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(2000,1)]);
const pdf=Buffer.concat([Buffer.from('%PDF-1.7\n'),Buffer.alloc(2000,32)]);

test('atestado: JPEG, PNG and PDF are accepted only when the bytes match the declared type and size', ()=>{
  const doc=leaveDocument({mime:'image/jpeg',data:jpeg.toString('base64')});
  assert.equal(doc.size,jpeg.length);assert.match(doc.sha256,/^[0-9a-f]{64}$/);
  assert.equal(leaveDocument({mime:'application/pdf',data:pdf.toString('base64')}).mime,'application/pdf');
  assert.throws(()=>leaveDocument({mime:'application/pdf',data:jpeg.toString('base64')}),BadRequestException,'a JPEG declared as PDF is refused');
  assert.throws(()=>leaveDocument({mime:'image/jpeg',data:Buffer.from([0xff,0xd8,0xff]).toString('base64')}),BadRequestException,'too small');
  assert.throws(()=>leaveDocument({mime:'image/jpeg',data:Buffer.concat([jpeg,Buffer.alloc(2_000_000)]).toString('base64')}),BadRequestException,'over 2 MB');
  assert.throws(()=>leaveDocument({mime:'text/html',data:jpeg.toString('base64')}),BadRequestException);
});

function service({request,task=null,inScope=false}){
  const prisma={
    leaveRequest:{findFirst:async()=>request},
    workflowTask:{findFirst:async q=>task&&q.where.assigneeUserId===task.assigneeUserId?{id:'t'}:null},
    employee:{findFirst:async()=>inScope?{id:'e1'}:null},
  };
  return new AttendanceService(prisma,{where:async()=>({})},{});
}
const request={employeeId:'e1',workflowId:'w1',attachment:{mime:'image/jpeg',content:jpeg,sha256:'a'.repeat(64)}};
const reader={tenantId:'t',userId:'hr',employeeId:'e9',roles:[{dataScope:'TENANT',permissionCodes:['leave.read']}]};

test('atestado: visible to its employee, the assigned approver and leave readers in scope, nobody else', async()=>{
  const own=await service({request}).leaveAttachment({tenantId:'t',userId:'u1',employeeId:'e1',roles:[]},'r1');
  assert.equal(own.mime,'image/jpeg');assert.equal(own.content.length,jpeg.length);
  assert.ok(await service({request,task:{assigneeUserId:'boss'}}).leaveAttachment({tenantId:'t',userId:'boss',employeeId:'e7',roles:[]},'r1'));
  await assert.rejects(service({request}).leaveAttachment({tenantId:'t',userId:'peer',employeeId:'e2',roles:[]},'r1'),ForbiddenException,'a colleague cannot read a medical document');
  assert.ok(await service({request,inScope:true}).leaveAttachment(reader,'r1'),'HR with leave.read over the employee');
  await assert.rejects(service({request,inScope:false}).leaveAttachment(reader,'r1'),ForbiddenException,'leave.read outside the scope is not enough');
  await assert.rejects(service({request:{...request,attachment:null}}).leaveAttachment(reader,'r1'),NotFoundException);
});
