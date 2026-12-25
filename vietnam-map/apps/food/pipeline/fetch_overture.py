# Tải dữ liệu Overture Maps cho Việt Nam: python fetch_overture.py <place|segment|water|land_use|division|division_area> <thư mục>
import sys,time,os,pyarrow.dataset as ds,pyarrow.fs as fs,pyarrow.compute as pc,pyarrow.parquet as pq
from urllib.parse import urlparse
R='2026-12-16.0'
themes={'place':'places','segment':'transportation','water':'base','land_use':'base','division_area':'divisions','division':'divisions'}
cols={'segment':['id','geometry','bbox','subtype','class','subclass','names','connectors','access_restrictions','road_flags','speed_limits','level_rules','prohibited_transitions'],
'water':['id','geometry','bbox','subtype','class','names'],'land_use':['id','geometry','bbox','subtype','class','names'],
'division_area':['id','geometry','bbox','subtype','class','names','country','region'],'division':['id','geometry','bbox','subtype','class','names','country','region','population'],'place':None}
t=sys.argv[1]; proxy=os.environ.get('HTTPS_PROXY'); ca=os.environ.get('SSL_CERT_FILE')
opt={}
if proxy: u=urlparse(proxy); opt['proxy_options']={'scheme':'http','host':u.hostname,'port':u.port}
if ca: opt['tls_ca_file_path']=ca
s=fs.S3FileSystem(anonymous=True,region='us-west-2',**opt)
t0=time.time()
d=ds.dataset(f'overturemaps-us-west-2/release/{R}/theme={themes[t]}/type={t}/',filesystem=s,format='parquet')
b=lambda k:ds.field('bbox',k)
f=(b('xmin')<109.6)&(b('xmax')>102.0)&(b('ymin')<23.5)&(b('ymax')>8.3)
c=[x for x in (cols[t] or d.schema.names) if x in d.schema.names]
w=None;n=0
sc=d.scanner(columns=c,filter=f,batch_readahead=4,fragment_readahead=4)
for batch in sc.to_batches():
    if not batch.num_rows: continue
    w=w or pq.ParquetWriter(f'{sys.argv[2]}/{t}.parquet',batch.schema)
    w.write_batch(batch);n+=batch.num_rows
w.close();print(t,n,round(time.time()-t0),'s',flush=True)
