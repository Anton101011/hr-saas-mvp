import os,tempfile
from datetime import datetime,timedelta,timezone
from pathlib import Path
with tempfile.TemporaryDirectory() as d:
 os.environ['HR_MVP_DB']=str(Path(d)/'test.sqlite3')
 from server.app.main import app
 from server.app.db import connect
 from fastapi.testclient import TestClient
 with TestClient(app) as client:
  headers={'X-Demo-User-ID':'u-hr'}
  data=client.get('/api/bootstrap',headers=headers).json()
  assert sum(x['count'] for x in data['organization_counts'])==2
  now=datetime.now(timezone.utc)
  payload={'cost_center_code':'CC-TEST','cost_center_name':'测试归属','primary_employee_id':'emp-1002','acting_employee_id':'emp-1002','acting_from':now.isoformat(),'acting_to':(now+timedelta(days=1)).isoformat()}
  response=client.patch('/api/org-units/dept-ops/metadata',headers=headers,json=payload)
  assert response.status_code==200,response.text
  meta=next(x for x in client.get('/api/bootstrap',headers=headers).json()['organization_metadata'] if x['org_id']=='dept-ops')
  assert meta['primary_name'] and meta['acting_name'] and meta['cost_center_code']=='CC-TEST'
  assert client.patch('/api/org-units/dept-ops/metadata',headers={'X-Demo-User-ID':'u-employee'},json=payload).status_code==403
  assert client.patch('/api/org-units/dept-ops/metadata',headers=headers,json={**payload,'acting_to':None}).status_code==422
  assert client.patch('/api/org-units/dept-ops/metadata',headers=headers,json={**payload,'primary_employee_id':'foreign'}).status_code==422
  with connect() as db:assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
 print('Prototype: bootstrap counts, metadata save/display, expiry validation, permissions and FK integrity passed')
