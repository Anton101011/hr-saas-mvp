import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url);
const {PGlite}=require('@electric-sql/pglite');const {btree_gist}=require('@electric-sql/pglite/contrib/btree_gist');
test('field policy migration preserves legacy access explicitly and rejects unknown fields, modes and foreign roles',async()=>{
 const db=new PGlite({extensions:{btree_gist}});
 try {
  const migrations=(await readdir(new URL('../prisma/migrations/',import.meta.url))).filter(n=>/^\d/.test(n)).sort();
  for(const name of migrations.filter(n=>n!=='20261030010000_role_field_policies'))await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const t=randomUUID(),foreign=randomUUID(),hr=randomUUID(),viewer=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'field-t\',\'Tenant\'),($2,\'field-f\',\'Foreign\')',[t,foreign]);
  await db.query('INSERT INTO "Role" (id,"tenantId",code,name) VALUES ($1,$2,\'HR\',\'HR\'),($3,$2,\'VIEW\',\'Viewer\')',[hr,t,viewer]);
  await db.exec(`INSERT INTO "Permission" (code,module,description) VALUES ('employees.read_private','employees','Private'),('employees.create','employees','Create')`);
  await db.query('INSERT INTO "RolePermission" ("tenantId","roleId","permissionCode") VALUES ($1,$2,\'employees.read_private\'),($1,$2,\'employees.create\')',[t,hr]);
  await db.exec(await readFile(new URL('../prisma/migrations/20261030010000_role_field_policies/migration.sql',import.meta.url),'utf8'));
  const insert='INSERT INTO "RoleFieldPolicy" ("tenantId","roleId",resource,field,"readMode",editable) VALUES ($1,$2,$3,$4,$5,false)';
  await assert.rejects(db.query(insert,[t,hr,'employee','salary','FULL']),e=>e.code==='23514');
  await db.query('DELETE FROM "RoleFieldPolicy" WHERE "tenantId"=$1 AND "roleId"=$2 AND field=\'phone\'',[t,viewer]);
  await assert.rejects(db.query(insert,[t,viewer,'employee','phone','UNMASKED']),e=>e.code==='23514');
  await assert.rejects(db.query(insert,[foreign,hr,'employee','email','FULL']),e=>e.code==='23503');
  const rows=(await db.query('SELECT field,"readMode",editable FROM "RoleFieldPolicy" WHERE "roleId"=$1 ORDER BY field',[hr])).rows;
  assert.deepEqual(rows,[{field:'email',readMode:'FULL',editable:true},{field:'phone',readMode:'FULL',editable:true}]);
  const v=(await db.query('SELECT "readMode",editable FROM "RoleFieldPolicy" WHERE "roleId"=$1 AND field=\'email\'',[viewer])).rows;
  assert.deepEqual(v,[{readMode:'HIDDEN',editable:false}]);
 } finally {await db.close();}
});
