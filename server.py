#!/usr/bin/env python3
"""Local sidewalk audit workspace. Python stdlib + PyMuPDF only."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from pathlib import Path
import json, re, sys, threading, uuid, os, base64, hmac
import fitz
ROOT = Path(__file__).resolve().parent
PROJECTS = ROOT / 'projects'; PROJECTS.mkdir(exist_ok=True)
LOCK=threading.Lock()
MAX_UPLOAD = 100 * 1024 * 1024

def get_projects():
    found=[]
    for item in sorted(PROJECTS.iterdir()):
        if item.is_dir() and (item/'source.pdf').is_file():
            try:
                with fitz.open(item/'source.pdf') as doc:
                    found.append({'id':item.name,'name':json.loads((item/'info.json').read_text()).get('name',item.name) if (item/'info.json').exists() else item.name,'pages':len(doc)})
            except Exception: continue
    return found

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw): super().__init__(*a,directory=str(ROOT),**kw)
    def _authorized(self):
        user=os.environ.get('STUDIO_USER','')
        password=os.environ.get('STUDIO_PASSWORD','')
        if not user or not password:
            return os.environ.get('STUDIO_REQUIRE_AUTH','0') != '1'
        auth=self.headers.get('Authorization','')
        try:
            if not auth.startswith('Basic '): return False
            value=base64.b64decode(auth[6:],validate=True).decode('utf-8')
        except Exception: return False
        return hmac.compare_digest(value, user+':'+password)
    def _check_auth(self):
        if self._authorized(): return True
        self.send_response(401)
        self.send_header('WWW-Authenticate','Basic realm="Sidewalk Audit Studio"')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        return False
    def log_message(self,format,*args): print('[server]',format%args)
    def json_out(self,data,status=200):
        raw=json.dumps(data).encode(); self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(raw)
    def json_error(self,msg,status=400): self.json_out({'error':str(msg)},status)
    def do_GET(self):
        if not self._check_auth(): return
        u=urlparse(self.path); q=parse_qs(u.query)
        if u.path=='/api/projects': return self.json_out(get_projects())
        if u.path=='/api/project':
            pid=q.get('id',[''])[0]; path=PROJECTS/pid/'source.pdf'
            if not re.fullmatch('[a-zA-Z0-9_-]+',pid) or not path.is_file(): return self.json_error('Project not found',404)
            with fitz.open(path) as doc:
                return self.json_out({'id':pid,'pages':len(doc),'sizes':[[round(p.rect.width,3),round(p.rect.height,3)] for p in doc]})
        if u.path in ('/api/render','/api/overlay','/api/vector'):
            pid=q.get('id',[''])[0]
            try: page=int(q.get('page',['0'])[0]); resolution=int(q.get('resolution',['1'])[0]); ink=int(q.get('ink',['0'])[0]); assert resolution in (1,2) and ink in (0,1)
            except: return self.json_error('Invalid page or resolution')
            if not re.fullmatch('[a-zA-Z0-9_-]+',pid):return self.json_error('Invalid project')
            path=PROJECTS/pid/'source.pdf';cache=PROJECTS/pid/'cache';cache.mkdir(exist_ok=True)
            image=cache/(f'{page:03}_vector_original.svg' if u.path=='/api/vector' else (f'{page:03}_overlay_original_v12.png' if u.path=='/api/overlay' else f'{page:03}_r{resolution}_original_v12.png'))
            if not path.is_file():return self.json_error('Project not found',404)
            if not image.is_file():
                with LOCK:
                    if not image.is_file():
                        with fitz.open(path) as doc:
                            if page<0 or page>=len(doc):return self.json_error('Invalid page')
                            p=doc[page]
                            if u.path=='/api/vector':
                                image.write_text(p.get_svg_image(text_as_path=True),encoding='utf-8')
                            else:
                              # Raster width kept at ~2800px for normal view and ~4300px for detailed inspection.
                             z=min(((3600 if u.path=='/api/overlay' else (3200 if resolution==1 else 5600)))/max(p.rect.width,p.rect.height),4.5)
                             pix=p.get_pixmap(matrix=fitz.Matrix(z,z),alpha=False,colorspace=fitz.csRGB)
                             from PIL import Image,ImageDraw
                             import io
                             rgb=Image.open(io.BytesIO(pix.tobytes('png'))).convert('RGB')
                             if u.path=='/api/overlay':
                                 # Alpha corresponds to actual source ink; a white PDF page is fully transparent.
                                 # Proposed dark strokes remain strongest while lighter existing strokes remain visible.
                                 import numpy as np
                                 rawpix=np.asarray(rgb,dtype=np.uint8)
                                 lum=rawpix.astype(np.float32).mean(axis=2)
                                 darkness=(255-lum)/255.0
                                 opacity=np.clip((darkness**.83)*2.65,0,1)*255
                                 alpha=opacity.astype('uint8')
                                 out=np.zeros((rgb.height,rgb.width,4),dtype=np.uint8)
                                 out[:,:,:3]=[5,12,17];out[:,:,3]=alpha
                                 Image.fromarray(out,'RGBA').save(str(image),compress_level=3)
                             else:rgb.save(str(image),compress_level=3)
            raw=image.read_bytes();self.send_response(200);self.send_header('Content-Type','image/svg+xml' if u.path=='/api/vector' else 'image/png');self.send_header('Content-Length',str(len(raw)));self.send_header('Cache-Control','public, max-age=86400');self.end_headers();self.wfile.write(raw);return
        return super().do_GET()
    def do_POST(self):
        if not self._check_auth(): return
        u=urlparse(self.path)
        if u.path=='/api/upload':
            try:
                length=int(self.headers.get('Content-Length','0'))
                if length<5 or length>MAX_UPLOAD: return self.json_error('PDF must be smaller than 100 MB')
                raw=self.rfile.read(length)
                if not raw.startswith(b'%PDF-'):return self.json_error('Please upload a PDF')
                with fitz.open(stream=raw,filetype='pdf') as doc:
                    if doc.page_count==0 or doc.page_count>400:return self.json_error('Unsupported page count')
                pid=uuid.uuid4().hex[:12]; folder=PROJECTS/pid;folder.mkdir()
                (folder/'source.pdf').write_bytes(raw)
                name=self.headers.get('X-File-Name','Uploaded plans').strip()[:150]
                (folder/'info.json').write_text(json.dumps({'name':name}))
                return self.json_out({'id':pid,'name':name})
            except Exception as e:return self.json_error(e)
        return self.json_error('Unknown endpoint',404)

def main():
    port=int(os.environ.get('PORT',sys.argv[1] if len(sys.argv)>1 else '8903'))
    print(f'\nSidewalk Audit Studio running at http://localhost:{port}\nPress Ctrl+C to stop.\n',flush=True)
    host='0.0.0.0' if os.environ.get('PORT') else '127.0.0.1'
    ThreadingHTTPServer((host,port),Handler).serve_forever()
if __name__=='__main__':main()
